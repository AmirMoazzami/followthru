import "server-only";
import { DateTime } from "luxon";
import { z } from "zod";
import { TODO_REMINDER_OPTIONS } from "@/lib/catalog";
import { betInterval, placeItem, POSTPONE_GAP_MINUTES, replanDay, type Interval, type Move, type PlanItem, type Priority } from "@/lib/planner";
import type { TodoView } from "@/lib/types";
import { buildView, loadLiveBundles } from "./challenges";
import { iso, sql, transaction, type Query } from "./db";
import { HttpError } from "./http";
import { newId } from "./ids";
import { insertNotification, type NewNotification } from "./notify";
import { sendPushToUser } from "./push";

const MAX_OPEN_TODOS = 200;

interface Owner {
  id: string;
  timezone: string;
}

type TodoRow = {
  id: string;
  user_id: string;
  title: string;
  priority: number;
  duration_minutes: number;
  scheduled_at: unknown;
  fixed: boolean;
  remind_minutes: number;
  status: string;
  postponed_count: number;
  done_at: unknown;
};

const priority = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const fields = {
  title: z.string().trim().min(1, "What do you need to do?").max(120),
  priority,
  durationMinutes: z.number().int().min(5).max(480),
  remindMinutes: z.number().int().refine((v) => TODO_REMINDER_OPTIONS.includes(v), "Unsupported reminder"),
  fixed: z.boolean(),
  date: z.iso.date(),
  startMinutes: z.number().int().min(0).max(1439),
};

export const createTodoSchema = z.object({
  title: fields.title,
  priority: fields.priority.default(2),
  durationMinutes: fields.durationMinutes.default(30),
  remindMinutes: fields.remindMinutes.default(10),
  fixed: fields.fixed.default(false),
  date: fields.date.optional(),
  /** Leave out to let the planner find a free time. */
  startMinutes: fields.startMinutes.optional(),
});

export const updateTodoSchema = z
  .object({ ...fields, done: z.boolean() })
  .partial()
  .refine((v) => (v.date === undefined) === (v.startMinutes === undefined), "Send a date and a time together");

export const postponeSchema = z.object({ to: z.enum(["later", "tomorrow"]) });

function todoView(r: TodoRow): TodoView {
  return {
    id: r.id,
    title: r.title,
    priority: r.priority as Priority,
    durationMinutes: r.duration_minutes,
    scheduledAt: iso(r.scheduled_at)!,
    fixed: r.fixed,
    remindMinutes: r.remind_minutes,
    status: r.status === "done" ? "done" : "open",
    postponedCount: r.postponed_count,
    doneAt: iso(r.done_at),
  };
}

function planItem(r: TodoRow): PlanItem {
  return {
    id: r.id,
    priority: r.priority as Priority,
    durationMinutes: r.duration_minutes,
    scheduledAt: Date.parse(iso(r.scheduled_at)!),
    fixed: r.fixed,
  };
}

function localTime(date: string, startMinutes: number, zone: string): number {
  return DateTime.fromISO(date, { zone })
    .set({ hour: Math.floor(startMinutes / 60), minute: startMinutes % 60 })
    .toMillis();
}

/** Open bet deadlines in real time. Demo bets can run ahead, so their offset is taken off. */
async function betIntervals(userId: string, now: Date): Promise<Interval[]> {
  const horizon = now.getTime() + 16 * 86_400_000;
  return (await loadLiveBundles(userId, now))
    .map((bundle) => buildView(bundle, now))
    .filter((c) => c.status === "active")
    .flatMap((c) =>
      c.calendar.flatMap((day) =>
        day.tasks
          .filter((t) => t.status === "upcoming" && t.kind === "task")
          .map((t) => Date.parse(t.dueAt) - c.clockOffsetMinutes * 60_000),
      ),
    )
    .filter((due) => due > now.getTime() && due < horizon)
    .map(betInterval);
}

/** One planner change at a time per user, so two taps can't book the same gap. */
async function withPlan<T>(user: Owner, fn: (q: Query, open: TodoRow[]) => Promise<T>): Promise<T> {
  return transaction(async (q) => {
    await q("select id from users where id = $1 for update", [user.id]);
    const open = await q<TodoRow>("select * from todos where user_id = $1 and status = 'open' order by scheduled_at", [user.id]);
    return fn(q, open);
  });
}

async function reschedule(q: Query, userId: string, moves: Move[]) {
  for (const move of moves) {
    await q("update todos set scheduled_at = $3, reminded_at = null, nudged_at = null where id = $1 and user_id = $2", [
      move.id,
      userId,
      new Date(move.scheduledAt),
    ]);
  }
}

/** A time the user just chose needs no reminder if it is already about to start. */
function remindedAt(scheduledAt: number, remindMinutes: number, now: Date): Date | null {
  return scheduledAt - remindMinutes * 60_000 <= now.getTime() ? now : null;
}

const FULL = "Your next two weeks are full. Pick a time yourself, or finish something first.";

export async function listTodos(user: Owner, now = new Date()): Promise<TodoView[]> {
  const startOfToday = DateTime.fromJSDate(now, { zone: user.timezone }).startOf("day").toJSDate();
  const rows = await sql<TodoRow>(
    `select * from todos where user_id = $1 and (status = 'open' or done_at >= $2) order by scheduled_at, priority, id`,
    [user.id, startOfToday],
  );
  return rows.map(todoView);
}

async function loadTodo(q: Query, userId: string, id: string): Promise<TodoRow> {
  const [row] = await q<TodoRow>("select * from todos where id = $1 and user_id = $2", [id, userId]);
  if (!row) throw new HttpError(404, "To-do not found.");
  return row;
}

export async function createTodo(user: Owner, input: z.infer<typeof createTodoSchema>, now = new Date()) {
  const bets = await betIntervals(user.id, now);
  return withPlan(user, async (q, open) => {
    if (open.length >= MAX_OPEN_TODOS) throw new HttpError(409, "That's a lot of open to-dos. Finish or delete a few first.");
    const id = newId("tdo");
    const today = DateTime.fromJSDate(now, { zone: user.timezone }).toISODate()!;
    const date = input.date ?? today;
    if (date < today) throw new HttpError(400, "Pick today or a later day.");
    let scheduledAt: number;
    let displaced: Move[] = [];
    if (input.startMinutes !== undefined) {
      scheduledAt = localTime(date, input.startMinutes, user.timezone);
      if (scheduledAt < now.getTime() - 60_000) throw new HttpError(400, "That time has already passed. Pick a later one.");
    } else {
      const draft: PlanItem = { id, priority: input.priority, durationMinutes: input.durationMinutes, scheduledAt: 0, fixed: false };
      const after = Math.max(now.getTime(), localTime(date, 0, user.timezone));
      const placed = placeItem(draft, open.map(planItem), bets, after, user.timezone);
      if (!placed) throw new HttpError(409, FULL);
      ({ scheduledAt, displaced } = placed);
    }
    const [row] = await q<TodoRow>(
      `insert into todos (id, user_id, title, priority, duration_minutes, scheduled_at, fixed, remind_minutes, reminded_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
      [id, user.id, input.title, input.priority, input.durationMinutes, new Date(scheduledAt),
        input.fixed && input.startMinutes !== undefined, input.remindMinutes,
        remindedAt(scheduledAt, input.remindMinutes, now)],
    );
    await reschedule(q, user.id, displaced);
    return { todo: todoView(row), moved: displaced.length };
  });
}

export async function updateTodo(user: Owner, id: string, input: z.infer<typeof updateTodoSchema>, now = new Date()): Promise<TodoView> {
  return transaction(async (q) => {
    const row = await loadTodo(q, user.id, id);
    let scheduledAt = Date.parse(iso(row.scheduled_at)!);
    if (input.date !== undefined && input.startMinutes !== undefined) {
      const next = localTime(input.date, input.startMinutes, user.timezone);
      if (next !== scheduledAt && next < now.getTime() - 60_000) throw new HttpError(400, "That time has already passed. Pick a later one.");
      scheduledAt = next;
    }
    const remind = input.remindMinutes ?? row.remind_minutes;
    const resetReminder = scheduledAt !== Date.parse(iso(row.scheduled_at)!) || remind !== row.remind_minutes;
    const done = input.done ?? row.status === "done";
    const [updated] = await q<TodoRow>(
      `update todos set title = $3, priority = $4, duration_minutes = $5, remind_minutes = $6, fixed = $7, scheduled_at = $8,
              status = $9, done_at = case when $9 = 'done' then coalesce(done_at, $10::timestamptz) end,
              reminded_at = case when $11 then null else reminded_at end,
              nudged_at = case when $11 then null else nudged_at end
        where id = $1 and user_id = $2 returning *`,
      [id, user.id, input.title ?? row.title, input.priority ?? row.priority, input.durationMinutes ?? row.duration_minutes,
        remind, input.fixed ?? row.fixed, new Date(scheduledAt), done ? "done" : "open", now, resetReminder],
    );
    return todoView(updated);
  });
}

export async function deleteTodo(user: Owner, id: string): Promise<void> {
  const rows = await sql("delete from todos where id = $1 and user_id = $2 returning id", [id, user.id]);
  if (rows.length === 0) throw new HttpError(404, "To-do not found.");
}

/** "I can't do it now": the next time that works today, or tomorrow. */
export async function postponeTodo(user: Owner, id: string, to: "later" | "tomorrow", now = new Date()) {
  const bets = await betIntervals(user.id, now);
  return withPlan(user, async (q, open) => {
    const row = open.find((r) => r.id === id);
    if (!row) {
      await loadTodo(q, user.id, id);
      throw new HttpError(409, "This one is already done.");
    }
    const item = planItem(row);
    const from = Math.max(now.getTime(), item.scheduledAt);
    const after =
      to === "later"
        ? from + POSTPONE_GAP_MINUTES * 60_000
        : DateTime.fromMillis(from, { zone: user.timezone }).plus({ days: 1 }).startOf("day").toMillis();
    const placed = placeItem(item, open.filter((r) => r.id !== id).map(planItem), bets, after, user.timezone);
    if (!placed) throw new HttpError(409, FULL);
    await q(
      `update todos set scheduled_at = $3, reminded_at = $4, nudged_at = null, postponed_count = postponed_count + 1
        where id = $1 and user_id = $2`,
      [id, user.id, new Date(placed.scheduledAt), remindedAt(placed.scheduledAt, row.remind_minutes, now)],
    );
    await reschedule(q, user.id, placed.displaced);
    return { todo: todoView(await loadTodo(q, user.id, id)), moved: placed.displaced.length };
  });
}

export async function replanTodos(user: Owner, now = new Date()) {
  const bets = await betIntervals(user.id, now);
  return withPlan(user, async (q, open) => {
    const moves = replanDay(open.map(planItem), bets, now.getTime(), user.timezone);
    await reschedule(q, user.id, moves);
    const endOfToday = DateTime.fromJSDate(now, { zone: user.timezone }).endOf("day").toMillis();
    return { moved: moves.length, rolledOver: moves.filter((m) => m.scheduledAt > endOfToday).length };
  });
}

/** Reminds before a to-do starts, then asks once if its time ran out and it is still open. */
export async function sendTodoReminders(now = new Date()): Promise<number> {
  type Due = TodoRow & { timezone: string };
  const starting = await sql<Due>(
    `update todos t set reminded_at = $1::timestamptz from users u
      where u.id = t.user_id and t.status = 'open' and t.remind_minutes > 0 and t.reminded_at is null
        and t.scheduled_at > $1::timestamptz
        and t.scheduled_at <= $1::timestamptz + make_interval(mins => t.remind_minutes)
      returning t.*, u.timezone`,
    [now],
  );
  const overdue = await sql<Due>(
    `update todos t set nudged_at = $1::timestamptz from users u
      where u.id = t.user_id and t.status = 'open' and t.remind_minutes > 0 and t.nudged_at is null
        and t.scheduled_at + make_interval(mins => t.duration_minutes) <= $1::timestamptz
        and t.scheduled_at > $1::timestamptz - interval '1 day'
      returning t.*, u.timezone`,
    [now],
  );
  const notes: NewNotification[] = [
    ...starting.map((t) => ({
      userId: t.user_id,
      kind: "todo_reminder",
      title: `${t.title} at ${DateTime.fromISO(iso(t.scheduled_at)!, { zone: t.timezone }).toFormat("h:mm a")}`,
      body: "Coming up. If you can't do it then, move it and FollowThru finds another time.",
    })),
    ...overdue.map((t) => ({
      userId: t.user_id,
      kind: "todo_overdue",
      title: `Did you get to "${t.title}"?`,
      body: "Mark it done, or move it to another time.",
    })),
  ];
  for (const note of notes) {
    await insertNotification(sql, note);
    await sendPushToUser(note.userId, { title: note.title, body: note.body, data: { kind: note.kind } });
  }
  return notes.length;
}
