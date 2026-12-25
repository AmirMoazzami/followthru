import "server-only";
import { DateTime } from "luxon";
import { z } from "zod";
import { TODO_REMINDER_OPTIONS } from "@/lib/catalog";
import {
  BET_BUFFER_MINUTES, betInterval, makeRoom, placeItem, POSTPONE_GAP_MINUTES, replanDay, type DayWindow,
  type Interval, type Move, type PlanItem, type Priority,
} from "@/lib/planner";
import type { ChallengeView, TodoView } from "@/lib/types";
import { plural } from "@/lib/format";
import { buildView, loadLiveBundles } from "./challenges";
import { dayStartedAt, dayWindow, getDaySettings, local, type Person } from "./day-settings";
import { iso, sql, transaction, type Query } from "./db";
import { HttpError } from "./http";
import { newId } from "./ids";
import { insertNotification } from "./notify";

const MAX_OPEN_TODOS = 200;
/** How long after a time box ends before an unanswered to-do counts as missed. */
export const MISSED_AFTER_MS = 15 * 60_000;
export const SNOOZE_MINUTES = 15;

type Owner = Person;

export type TodoRow = {
  id: string;
  user_id: string;
  title: string;
  priority: number;
  duration_minutes: number;
  scheduled_at: unknown;
  fixed: boolean;
  timed: boolean;
  remind_minutes: number;
  status: string;
  postponed_count: number;
  done_at: unknown;
  /** Set when a reminder, or the question at the start, would only repeat what the user just did. */
  reminded_at: unknown;
  nudged_at: unknown;
  started_at: unknown;
  snoozed_count: number;
  left_alone: boolean;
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
export const answerSchema = z.object({ answer: z.enum(["on_it", "done", "more", "snooze", "later"]) })
export type TodoAnswer = z.infer<typeof answerSchema>["answer"];

export function todoView(r: TodoRow): TodoView {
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
    startedAt: iso(r.started_at),
    snoozedCount: r.snoozed_count,
  };
}

/** A time the user chose holds until it passes. After that only appointments (`fixed`) stay put. */
function planItem(r: TodoRow, now: Date): PlanItem {
  const scheduledAt = Date.parse(iso(r.scheduled_at)!);
  return {
    id: r.id,
    priority: r.priority as Priority,
    durationMinutes: r.duration_minutes,
    scheduledAt,
    fixed: r.fixed || (r.timed && scheduledAt >= now.getTime()),
  };
}

function localTime(date: string, startMinutes: number, zone: string): number {
  return DateTime.fromISO(date, { zone })
    .set({ hour: Math.floor(startMinutes / 60), minute: startMinutes % 60 })
    .toMillis();
}

/** Time that can't be booked: goal deadlines, and what is busy in a connected calendar. */
async function busyIntervals(userId: string, now: Date, catchingUp = false): Promise<Interval[]> {
  const [deadlines, rows] = await Promise.all([
    betIntervals(userId, now, catchingUp),
    sql<{ busy: Interval[] }>("select busy from connections where user_id = $1", [userId]),
  ]);
  return [...deadlines, ...rows.flatMap((r) => r.busy).filter((b) => b.end > now.getTime())];
}

/** Open bet deadlines in real time. Demo bets can run ahead, so their offset is taken off. */
async function betIntervals(userId: string, now: Date, catchingUp: boolean): Promise<Interval[]> {
  const horizon = now.getTime() + 16 * 86_400_000;
  const goals = await activeGoals(userId, now);
  // A late goal task can still be saved before midnight, so it gets the next half hours before anything else.
  const late = catchingUp ? goals.flatMap((c) => (c.today?.tasks ?? []).filter((t) => t.status === "overdue" && t.kind === "task")) : [];
  const first = late.map((_, i) => betInterval(now.getTime() + (i + 1) * BET_BUFFER_MINUTES * 60_000));
  const deadlines = goals
    .flatMap((c) =>
      c.calendar.flatMap((day) =>
        day.tasks
          .filter((t) => t.status === "upcoming" && t.kind === "task")
          .map((t) => Date.parse(t.dueAt) - c.clockOffsetMinutes * 60_000),
      ),
    )
    .filter((due) => due > now.getTime() && due < horizon)
    .map(betInterval);
  return [...first, ...deadlines];
}

/** Goals with money on them, the most money first. */
export async function activeGoals(userId: string, now: Date): Promise<ChallengeView[]> {
  return (await loadLiveBundles(userId, now))
    .map((bundle) => buildView(bundle, now))
    .filter((c) => c.status === "active")
    .sort((a, b) => b.atStakeCents - a.atStakeCents);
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
    await q("update todos set scheduled_at = $3, timed = false, reminded_at = null, nudged_at = null, started_at = null, left_alone = false where id = $1 and user_id = $2", [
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

const askWindow = (now: Date) => new Date(now.getTime() + 5 * 60_000);
/** Something that starts right when the user says so needs no "are you on it?" on top. */
const askedAlready = (scheduledAt: number, now: Date) => (scheduledAt <= askWindow(now).getTime() ? now : null);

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
  const [bets, window] = await Promise.all([busyIntervals(user.id, now), dayWindow(user, now)]);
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
      const mine: PlanItem = { id, priority: input.priority, durationMinutes: input.durationMinutes, scheduledAt, fixed: true };
      displaced = makeRoom(mine, open.map((r) => planItem(r, now)), bets, now.getTime(), user.timezone, window);
    } else {
      const draft: PlanItem = { id, priority: input.priority, durationMinutes: input.durationMinutes, scheduledAt: 0, fixed: false };
      const after = Math.max(now.getTime(), localTime(date, 0, user.timezone));
      const placed = placeItem(draft, open.map((r) => planItem(r, now)), bets, after, user.timezone, window);
      if (!placed) throw new HttpError(409, FULL);
      ({ scheduledAt, displaced } = placed);
    }
    const [row] = await q<TodoRow>(
      `insert into todos (id, user_id, title, priority, duration_minutes, scheduled_at, fixed, remind_minutes, reminded_at, timed, nudged_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning *`,
      [id, user.id, input.title, input.priority, input.durationMinutes, new Date(scheduledAt),
        input.fixed && input.startMinutes !== undefined, input.remindMinutes,
        remindedAt(scheduledAt, input.remindMinutes, now), input.startMinutes !== undefined, askedAlready(scheduledAt, now)],
    );
    await reschedule(q, user.id, displaced);
    return { todo: todoView(row), moved: displaced.length };
  });
}

export async function updateTodo(user: Owner, id: string, input: z.infer<typeof updateTodoSchema>, now = new Date()): Promise<TodoView> {
  const [bets, window] = await Promise.all([busyIntervals(user.id, now), dayWindow(user, now)]);
  return withPlan(user, async (q, open) => {
    const row = await loadTodo(q, user.id, id);
    let scheduledAt = Date.parse(iso(row.scheduled_at)!);
    if (input.date !== undefined && input.startMinutes !== undefined) {
      const next = localTime(input.date, input.startMinutes, user.timezone);
      if (next !== scheduledAt && next < now.getTime() - 60_000) throw new HttpError(400, "That time has already passed. Pick a later one.");
      scheduledAt = next;
    }
    const moved = scheduledAt !== Date.parse(iso(row.scheduled_at)!);
    const remind = input.remindMinutes ?? row.remind_minutes;
    const resetReminder = moved || remind !== row.remind_minutes;
    const done = input.done ?? row.status === "done";
    const [updated] = await q<TodoRow>(
      `update todos set title = $3, priority = $4, duration_minutes = $5, remind_minutes = $6, fixed = $7, scheduled_at = $8,
              status = $9, done_at = case when $9 = 'done' then coalesce(done_at, $10::timestamptz) end,
              reminded_at = case when $11 then null else reminded_at end,
              nudged_at = case when $11 then null else nudged_at end,
              started_at = case when $12 then null else started_at end,
              left_alone = left_alone and not $12,
              timed = timed or $12
        where id = $1 and user_id = $2 returning *`,
      [id, user.id, input.title ?? row.title, input.priority ?? row.priority, input.durationMinutes ?? row.duration_minutes,
        remind, input.fixed ?? row.fixed, new Date(scheduledAt), done ? "done" : "open", now, resetReminder, moved],
    );
    if (moved && !done) {
      const others = open.filter((r) => r.id !== id).map((r) => planItem(r, now));
      await reschedule(q, user.id, makeRoom({ ...planItem(updated, now), fixed: true }, others, bets, now.getTime(), user.timezone, window));
    }
    return todoView(updated);
  });
}

export async function deleteTodo(user: Pick<Owner, "id">, id: string): Promise<void> {
  const rows = await sql("delete from todos where id = $1 and user_id = $2 returning id", [id, user.id]);
  if (rows.length === 0) throw new HttpError(404, "To-do not found.");
}

/** "I can't do it now": the next time that works today, or tomorrow. */
export async function postponeTodo(user: Owner, id: string, to: "later" | "tomorrow", now = new Date()) {
  const [bets, window] = await Promise.all([busyIntervals(user.id, now), dayWindow(user, now)]);
  return withPlan(user, async (q, open) => {
    const row = open.find((r) => r.id === id);
    if (!row) {
      await loadTodo(q, user.id, id);
      throw new HttpError(409, "This one is already done.");
    }
    const item = planItem(row, now);
    const from = Math.max(now.getTime(), item.scheduledAt);
    const after =
      to === "later"
        ? from + POSTPONE_GAP_MINUTES * 60_000
        : DateTime.fromMillis(from, { zone: user.timezone }).plus({ days: 1 }).startOf("day").toMillis();
    const placed = placeItem(item, open.filter((r) => r.id !== id).map((r) => planItem(r, now)), bets, after, user.timezone, window);
    if (!placed) throw new HttpError(409, FULL);
    await q(
      `update todos set scheduled_at = $3, reminded_at = $4, nudged_at = null, timed = false, started_at = null,
              snoozed_count = 0, left_alone = false, postponed_count = postponed_count + 1
        where id = $1 and user_id = $2`,
      [id, user.id, new Date(placed.scheduledAt), remindedAt(placed.scheduledAt, row.remind_minutes, now)],
    );
    await reschedule(q, user.id, placed.displaced);
    return { todo: todoView(await loadTodo(q, user.id, id)), moved: placed.displaced.length };
  });
}

async function rebuild(q: Query, user: Owner, open: TodoRow[], bets: Interval[], window: DayWindow, now: Date, keep: string[] = []) {
  const items = open.map((r) => planItem(r, now)).map((i) => (keep.includes(i.id) ? { ...i, fixed: true } : i));
  const moves = replanDay(items, bets, now.getTime(), user.timezone, window);
  await reschedule(q, user.id, moves);
  const endOfToday = local(now, user.timezone).endOfDay;
  return { moves, moved: moves.length, rolledOver: moves.filter((m) => m.scheduledAt > endOfToday).length };
}

export async function replanTodos(user: Owner, now = new Date()) {
  const [bets, window] = await Promise.all([busyIntervals(user.id, now, true), dayWindow(user, now)]);
  return withPlan(user, async (q, open) => {
    const { moved, rolledOver } = await rebuild(q, user, open, bets, window, now);
    return { moved, rolledOver };
  });
}

const endOf = (r: TodoRow) => Date.parse(iso(r.scheduled_at)!) + r.duration_minutes * 60_000;

/** What is on right now. It keeps its box while the rest of the day moves around it. */
const running = (r: TodoRow, now: Date) => Date.parse(iso(r.scheduled_at)!) <= now.getTime() && endOf(r) > now.getTime();

/** What the user says when FollowThru checks in. "more" keeps going for 15 minutes and shifts what follows. */
export async function answerTodo(user: Owner, id: string, answer: TodoAnswer, now = new Date()) {
  if (answer === "done") await updateTodo(user, id, { done: true }, now);
  else if (answer === "later") await postponeTodo(user, id, "later", now);
  else {
    const [bets, window] = await Promise.all([busyIntervals(user.id, now), dayWindow(user, now)]);
    const fits = await withPlan(user, async (q, open) => {
      const row = open.find((r) => r.id === id);
      if (!row) {
        await loadTodo(q, user.id, id);
        throw new HttpError(409, "This one is already done.");
      }
      const others = open.filter((r) => r.id !== id).map((r) => planItem(r, now));
      const start = Date.parse(iso(row.scheduled_at)!);
      let item: PlanItem = { ...planItem(row, now), fixed: true };
      if (answer === "more") {
        const minutes = Math.ceil((now.getTime() + MISSED_AFTER_MS - start) / 300_000) * 5;
        if (start > now.getTime() || minutes > 480) throw new HttpError(409, "Move this one to a new time instead.");
        await q("update todos set duration_minutes = $3, started_at = coalesce(started_at, $4), left_alone = false where id = $1 and user_id = $2", [id, user.id, minutes, now]);
        item = { ...item, durationMinutes: minutes };
      } else if (answer === "on_it") {
        // Starting early, or after its time ran out, gives it a full box from this moment.
        const scheduledAt = start <= now.getTime() && endOf(row) > now.getTime() ? start : Math.floor(now.getTime() / 60_000) * 60_000;
        await q("update todos set started_at = $3, scheduled_at = $4, snoozed_count = 0, left_alone = false where id = $1 and user_id = $2", [id, user.id, now, new Date(scheduledAt)]);
        item = { ...item, scheduledAt };
      } else {
        const scheduledAt = Math.ceil((now.getTime() + SNOOZE_MINUTES * 60_000) / 300_000) * 300_000;
        const bedtime = DateTime.fromJSDate(now, { zone: user.timezone }).startOf("day").set({ hour: Math.floor(window.endMinutes / 60), minute: window.endMinutes % 60 });
        if (scheduledAt + item.durationMinutes * 60_000 > bedtime.toMillis()) return false;
        await q(
          `update todos set scheduled_at = $3, timed = true, started_at = null, nudged_at = null, left_alone = false, reminded_at = $4,
                  snoozed_count = snoozed_count + 1 where id = $1 and user_id = $2`,
          [id, user.id, new Date(scheduledAt), now],
        );
        item = { ...item, scheduledAt };
      }
      await reschedule(q, user.id, makeRoom(item, others, bets, now.getTime(), user.timezone, window));
      return true;
    });
    // Snoozing this late would run past bedtime, so it gets the next time that works.
    if (!fits) await postponeTodo(user, id, "later", now);
  }
  return { todos: await listTodos(user, now) };
}

/** The goal task to do first today: a late one that can still be saved, then the next deadline. */
function topGoal(goals: ChallengeView[]) {
  const open = goals.flatMap((c) =>
    (c.today?.tasks ?? []).filter((t) => t.kind === "task" && t.canCheckIn).map((t) => ({ ...t, atStakeCents: c.atStakeCents, due: Date.parse(t.dueAt) - c.clockOffsetMinutes * 60_000 })),
  );
  const [first] = open.sort((a, b) => a.due - b.due);
  return first ? { title: first.title, dueLabel: first.dueLabel, atStakeCents: first.atStakeCents } : null;
}

/** Begins the day: everything planned or carried over is laid out from this moment, most important first. */
export async function startDay(user: Owner, now = new Date()) {
  const before = await dayStartedAt(user, now);
  const { date, startOfDay, endOfDay } = local(now, user.timezone);
  const goal = topGoal(await activeGoals(user.id, now));
  await sql("insert into day_starts (user_id, local_date, started_at) values ($1, $2, $3) on conflict do nothing", [user.id, date, now]);
  const [bets, window] = await Promise.all([busyIntervals(user.id, now, true), dayWindow(user, now)]);
  return withPlan(user, async (q, open) => {
    const [{ already }] = await q<{ already: number }>(
      "select coalesce(sum(carried), 0)::int as already from day_rebuilds where user_id = $1 and created_at >= $2",
      [user.id, new Date(startOfDay)],
    );
    const carried = before ? 0 : already + open.filter((r) => Date.parse(iso(r.scheduled_at)!) < startOfDay).length;
    if (!before) {
      await rebuild(q, user, open, bets, window, now);
      await q("update todos set nudged_at = $2 where user_id = $1 and status = 'open' and scheduled_at between $2 and $3", [user.id, now, askWindow(now)]);
    }
    const today = (await q<TodoRow>("select * from todos where user_id = $1 and status = 'open' and scheduled_at <= $2 order by scheduled_at", [
      user.id,
      new Date(endOfDay),
    ])).map(todoView);
    return { startedAt: before ?? now.toISOString(), carried, today, goal };
  });
}

/** Moves flexible to-dos off meetings that turned up in a connected calendar. */
export async function makeWay(user: Owner, meetings: Interval[], now = new Date()): Promise<void> {
  const [bets, window] = await Promise.all([busyIntervals(user.id, now), dayWindow(user, now)]);
  await withPlan(user, async (q, open) => {
    const hit = (r: TodoRow) => !r.fixed && !running(r, now) && endOf(r) > now.getTime() && meetings.some((m) => Date.parse(iso(r.scheduled_at)!) < m.end && endOf(r) > m.start);
    const inTheWay = open.filter(hit);
    for (const row of inTheWay.sort((a, b) => a.priority - b.priority)) {
      const others = (await q<TodoRow>("select * from todos where user_id = $1 and status = 'open' and id <> $2", [user.id, row.id])).filter((r) => !hit(r));
      const placed = placeItem({ ...planItem(row, now), fixed: false }, others.map((r) => ({ ...planItem(r, now), fixed: true })), bets, now.getTime(), user.timezone, window);
      if (placed) await reschedule(q, user.id, [{ id: row.id, scheduledAt: placed.scheduledAt }]);
    }
  });
}

type Before = { id: string; from: string; to: number; timed: boolean; missed: boolean };

/** Fits what was missed into the time left before bed, most important first. The user can take it back. */
export async function catchUp(user: Owner, now = new Date()): Promise<{ missed: string[]; next: TodoView | null } | null> {
  const settings = await getDaySettings(user.id);
  const { minutes, startOfDay, endOfDay } = local(now, user.timezone);
  if (!settings.autoReplan || minutes < settings.wakeMinutes || minutes >= settings.sleepMinutes) return null;
  const startOf = (r: TodoRow) => Date.parse(iso(r.scheduled_at)!);
  // "Keep my times" holds for the day it was said.
  const leave = (r: TodoRow) => r.left_alone && startOf(r) >= startOfDay;
  const isMissed = (r: TodoRow) => !r.fixed && !leave(r) && endOf(r) + MISSED_AFTER_MS <= now.getTime();
  const [bets, window, goals, startedDay] = await Promise.all([
    busyIntervals(user.id, now, true), dayWindow(user, now), activeGoals(user.id, now), dayStartedAt(user, now),
  ]);
  return withPlan(user, async (q, open) => {
    const missed = open.filter(isMissed);
    if (missed.length === 0) return null;
    const carried = missed.filter((r) => startOf(r) < startOfDay).length;
    // Before the day has begun nothing is really under way, so yesterday's most important thing can go first.
    const underWay = (r: TodoRow) => running(r, now) && (r.started_at !== null || startedDay !== null || carried === 0);
    const { moves, rolledOver } = await rebuild(q, user, open, bets, window, now, open.filter((r) => underWay(r) || leave(r)).map((r) => r.id));
    if (moves.length === 0) return null;
    await q("update todos set postponed_count = postponed_count + 1, snoozed_count = 0 where id = any($1::text[]) and user_id = $2", [
      missed.map((r) => r.id),
      user.id,
    ]);
    const [next] = await q<TodoRow>(
      "select * from todos where user_id = $1 and status = 'open' and scheduled_at >= $2 order by scheduled_at limit 1",
      [user.id, now],
    );
    const time = (ms: number) => DateTime.fromMillis(ms, { zone: user.timezone });
    const late = goals.flatMap((c) => (c.today?.tasks ?? []).filter((t) => t.status === "overdue" && t.kind === "task"))[0];
    const first = late
      ? `First, your goal: ${late.title}.`
      : next && `Next: ${next.title} at ${time(startOf(next)).toFormat(startOf(next) > endOfDay ? "h:mm a 'on' cccc" : "h:mm a")}.`;
    const names = missed.length === 1 ? `"${missed[0].title}" wasn't marked done` : `${missed.length} to-dos weren't marked done`;
    const bedtime = time(startOfDay).set({ hour: Math.floor(settings.sleepMinutes / 60), minute: settings.sleepMinutes % 60 }).toFormat("h:mm a");
    const id = newId("rbd");
    const note =
      carried > 0
        ? {
            title: "Yesterday carries over",
            body: `${plural(carried, "thing")} moved to today and sorted in with the rest, most important first. ${first ?? ""}`,
          }
        : {
            title: "I rearranged your day",
            body: `${names}, so ${rolledOver > 0 ? `the most important things fill the time before ${bedtime} and ${plural(rolledOver, "thing")} moved to another day` : `what's left is laid out again before ${bedtime}, most important first`}. ${first ?? ""}`,
          };
    const before: Before[] = moves.map((m) => {
      const row = open.find((r) => r.id === m.id)!;
      return { id: m.id, from: iso(row.scheduled_at)!, to: m.scheduledAt, timed: row.timed, missed: missed.includes(row) };
    });
    await q("insert into day_rebuilds (id, user_id, title, body, before, carried, created_at) values ($1, $2, $3, $4, $5, $6, $7)", [
      id, user.id, note.title, note.body.trim(), JSON.stringify(before), carried, now,
    ]);
    // One standing note instead of a pile of them. Phones and watches get it from the check-ins.
    await q("delete from notifications where user_id = $1 and kind = 'day_rebuilt' and read_at is null", [user.id]);
    await insertNotification(q, { userId: user.id, kind: "day_rebuilt", title: note.title, body: note.body.trim() });
    return { missed: missed.map((r) => r.title), next: next ? todoView(next) : null };
  });
}

/** "Keep my times": puts everything the last rearranging moved back, and leaves it there for today. */
export async function keepTimes(user: Owner, rebuildId: string, now = new Date()): Promise<void> {
  await withPlan(user, async (q, open) => {
    const [row] = await q<{ before: Before[] }>(
      `update day_rebuilds set undone_at = $3 where id = $1 and user_id = $2 and undone_at is null and carried = 0 and created_at >= $4
        and id = (select id from day_rebuilds where user_id = $2 order by created_at desc limit 1) returning before`,
      [rebuildId, user.id, now, new Date(local(now, user.timezone).startOfDay)],
    );
    if (!row) throw new HttpError(409, "Your day has changed since then, so there's nothing to put back.");
    for (const was of row.before) {
      // Anything finished or moved by hand since then stays as it is.
      const todo = open.find((r) => r.id === was.id);
      if (!todo || Date.parse(iso(todo.scheduled_at)!) !== was.to) continue;
      await q(
        `update todos set scheduled_at = $3, timed = $4, left_alone = true, started_at = null,
                postponed_count = greatest(postponed_count - $5, 0) where id = $1 and user_id = $2`,
        [was.id, user.id, was.from, was.timed, was.missed ? 1 : 0],
      );
    }
  });
}
