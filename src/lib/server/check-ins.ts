import "server-only";
import { DateTime } from "luxon";
import { z } from "zod";
import { buttonsFor, categoryOf, CHECK_IN_LATE_MS } from "@/lib/check-in-buttons";
import { formatMoney, plural } from "@/lib/format";
import type { CheckInView, DayStartResult } from "@/lib/types";
import { checkInTask } from "./challenges";
import { getDaySettings, local, type Person } from "./day-settings";
import { iso, sql } from "./db";
import { focusView, watchOut } from "./focus";
import { HttpError } from "./http";
import { insertNotification } from "./notify";
import { sendPushToUser } from "./push";
import { idParam } from "./schemas";
import { activeGoals, answerTodo, keepTimes, MISSED_AFTER_MS, startDay, type TodoRow } from "./todos";

const MINUTE = 60_000;
/** How long a rearranged day can still be put back from the app. */
const REBUILT_FOR_MS = 120 * MINUTE;
const AHEAD_MS = 7 * 86_400_000;
const GOAL_SNOOZE_MINUTES = 10;
const MAX_CHECK_INS = 100;
/** What happened to money, and the coach's morning warning. Android phones and watches have no push, so they pick it up here. */
const NEWS = ["strike", "taken", "failed", "completed", "coach_warning"];
/** Shorter to-dos, like a phone call, don't need a warning about what could pull them away. */
const WARN_FROM_MINUTES = 25;

/** Every check-in from now on, for whichever device rings: the start and end of each to-do, goal deadlines and changes to the day. */
export async function checkIns(user: Person, now = new Date()): Promise<CheckInView[]> {
  const [settings, todos, goals, snoozes, [rebuild], news, focus] = await Promise.all([
    getDaySettings(user.id),
    sql<TodoRow>("select * from todos where user_id = $1 and status = 'open' and remind_minutes > 0 order by scheduled_at", [user.id]),
    activeGoals(user.id, now),
    sql<{ task_id: string; local_date: string; until_at: unknown }>(
      "select s.task_id, s.local_date, s.until_at from goal_snoozes s join tasks t on t.id = s.task_id join challenges c on c.id = t.challenge_id where c.user_id = $1",
      [user.id],
    ),
    sql<{ id: string; title: string; body: string; carried: number; created_at: unknown; undone_at: unknown }>(
      "select * from day_rebuilds where user_id = $1 order by created_at desc limit 1",
      [user.id],
    ),
    sql<{ id: string; title: string; body: string; challenge_id: string | null; kind: string; created_at: unknown }>(
      `select * from notifications where user_id = $1 and kind = any($2::text[]) and read_at is null
          and created_at > $3::timestamptz - interval '1 day' and created_at <= $3 order by created_at desc limit 5`,
      [user.id, NEWS, now],
    ),
    focusView(user, now),
  ]);
  const { startOfDay } = local(now, user.timezone);
  const clock = (ms: number) => DateTime.fromMillis(ms, { zone: user.timezone }).toFormat("h:mm a");
  const list: CheckInView[] = [];
  const add = (at: number, item: Omit<CheckInView, "at">) => list.push({ ...item, at: new Date(at).toISOString() });
  const silent = { title: "", body: "", path: "/today", actions: [], kind: "sync" as const };

  for (const todo of todos) {
    const start = Date.parse(iso(todo.scheduled_at)!);
    const end = start + todo.duration_minutes * MINUTE;
    const about = { todoId: todo.id, path: "/today" };
    if (!todo.reminded_at) {
      add(start - todo.remind_minutes * MINUTE, {
        ...about,
        id: `soon:${todo.id}:${start}`,
        kind: "soon",
        title: `${todo.title} at ${clock(start)}`,
        body: "Coming up. If you can't do it then, I'll find another time.",
        actions: buttonsFor("soon"),
      });
    }
    if (settings.checkIns && !todo.started_at && !todo.nudged_at) {
      const back = todo.snoozed_count > 0;
      add(start, {
        ...about,
        id: `start:${todo.id}:${start}`,
        kind: "start",
        title: back ? "Ready to continue your day?" : `Time for ${todo.title}`,
        body:
          (back ? `${todo.title} is up, until ${clock(end)}.` : `Are you on it? It runs until ${clock(end)}.`) +
          (todo.duration_minutes >= WARN_FROM_MINUTES ? watchOut(focus.noGo, start, user.timezone) : ""),
        actions: buttonsFor("start"),
      });
    }
    const moves = settings.autoReplan && !todo.fixed && !todo.left_alone;
    add(end, {
      ...about,
      id: `check:${todo.id}:${end}`,
      kind: "check",
      title: `Did you do it? ${todo.title}`,
      body: moves
        ? "No answer in 15 minutes and I'll rearrange the rest of your day around it."
        : "Mark it done, take 15 more minutes, or move it.",
      actions: buttonsFor("check"),
    });
    if (moves) add(end + MISSED_AFTER_MS, { ...silent, id: `sync:${todo.id}:${end}` });
  }

  if (focus.session) {
    const end = Date.parse(focus.session.endsAt);
    const todo = todos.find((t) => t.id === focus.session!.todoId);
    // Its to-do already asks "did you do it?" at about the same moment.
    const asked = todo && Math.abs(Date.parse(iso(todo.scheduled_at)!) + todo.duration_minutes * MINUTE - end) < 5 * MINUTE;
    if (!asked) {
      add(end, {
        id: `focus:${focus.session.id}`,
        kind: "focus",
        title: `Time's up: ${focus.session.title}`,
        body: "Open it to finish, and say what got in the way.",
        path: "/focus",
        actions: [],
      });
    }
  }

  for (const goal of goals) {
    const lead = new Map(goal.tasks.map((t) => [t.id, t.remindMinutes]));
    const until = new Map(snoozes.map((s) => [`${s.task_id}|${s.local_date}`, Date.parse(iso(s.until_at)!)]));
    const risk = `${formatMoney(goal.atStakeCents)} of your deposit is at risk.`;
    for (const day of goal.calendar) {
      for (const task of day.tasks) {
        if (task.status !== "upcoming" && task.status !== "overdue") continue;
        // Demo goals can run ahead, so their offset is taken off.
        const due = Date.parse(task.dueAt) - goal.clockOffsetMinutes * MINUTE;
        const minutes = lead.get(task.taskId) ?? 0;
        const coach = task.kind === "coach";
        const about = {
          challengeId: goal.id,
          taskId: task.taskId,
          path: coach ? "/coach?checkin=1" : `/goals/${goal.id}`,
          actions: buttonsFor(coach ? "coach" : "goal"),
        };
        const key = `${task.taskId}:${due}`;
        if (minutes > 0) {
          add(due - minutes * MINUTE, {
            ...about,
            id: `goal:${key}`,
            kind: "goal",
            title: coach ? "Coach check-in due soon" : `${task.title}: due ${task.dueLabel}`,
            body: `${risk} Check in on time.`,
          });
        }
        add(due, {
          ...about,
          id: `late:${key}`,
          kind: "goal_late",
          title: `Deadline passed: ${task.title}`,
          body: "Do it and check in before midnight, or today counts as a missed day.",
        });
        const again = until.get(`${task.taskId}|${day.date}`);
        if (again && (task.status === "overdue" || again < due)) {
          add(again, {
            ...about,
            id: `goal:${key}:${again}`,
            kind: "goal",
            title: "Ready to continue your day?",
            body: `${task.title} ${again < due ? `is due at ${task.dueLabel}` : "still counts if you check in before midnight"}. ${risk}`,
          });
        }
      }
    }
  }

  if (rebuild && !rebuild.undone_at) {
    add(Date.parse(iso(rebuild.created_at)!), {
      id: rebuild.id,
      kind: "rebuilt",
      title: rebuild.title,
      body: rebuild.body,
      path: "/today",
      rebuildId: rebuild.id,
      actions: buttonsFor(rebuild.carried > 0 ? "carried" : "rebuilt"),
    });
  }

  for (const d of [0, 1, 2]) {
    const day = DateTime.fromMillis(startOfDay, { zone: user.timezone }).plus({ days: d });
    const at = (minutes: number) => day.set({ hour: Math.floor(minutes / 60), minute: minutes % 60 }).toMillis();
    add(at(settings.wakeMinutes) + MINUTE, { ...silent, id: `sync:wake:${day.toISODate()}` });
    add(at(settings.eveningMinutes), {
      id: `evening:${day.toISODate()}`,
      kind: "evening",
      title: "Plan your next day",
      body: "Say how today went and what tomorrow needs. Your plan is ready when you wake up.",
      path: "/plan?tab=journal",
      actions: [],
    });
  }

  const due = list.filter((c) => Date.parse(c.at) > now.getTime() - (c.kind === "rebuilt" ? REBUILT_FOR_MS : CHECK_IN_LATE_MS) && Date.parse(c.at) < now.getTime() + AHEAD_MS);
  for (const n of news) {
    due.push({
      id: n.id, at: iso(n.created_at)!, kind: "news", title: n.title, body: n.body, actions: [],
      path: n.challenge_id ? `/goals/${n.challenge_id}` : n.kind === "coach_warning" ? "/focus" : "/inbox",
    });
  }
  return due.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(0, MAX_CHECK_INS);
}

export const actSchema = z.object({
  action: z.enum(["on_it", "done", "more", "snooze", "later", "keep", "start_day"]),
  todoId: idParam.optional(),
  challengeId: idParam.optional(),
  taskId: idParam.optional(),
  rebuildId: idParam.optional(),
});

export function startMessage({ today, carried, goal }: DayStartResult): string {
  const top = goal ? ` Your goal comes first: ${goal.title} by ${goal.dueLabel}, ${formatMoney(goal.atStakeCents)} on it.` : "";
  if (today.length === 0) return `Your day is on.${top || " Nothing is planned yet."}`;
  return `${plural(today.length, "thing")} today${carried > 0 ? `, ${carried} carried over` : ""}.${top || ` First: ${today[0].title}.`}`;
}

/** One tap on a check-in, from a notification, a watch or the app. Returns what it did, in words. */
export async function act(user: Person, input: z.infer<typeof actSchema>, now = new Date()): Promise<string> {
  const { action, todoId, challengeId, taskId, rebuildId } = input;
  const label = (ms: number) => {
    const t = DateTime.fromMillis(ms, { zone: user.timezone });
    return t.toFormat(ms > local(now, user.timezone).endOfDay ? "cccc 'at' h:mm a" : "h:mm a");
  };
  if (action === "start_day") return startMessage(await startDay(user, now));
  if (action === "keep") {
    if (!rebuildId) throw new HttpError(400, "Nothing to put back.");
    await keepTimes(user, rebuildId, now);
    return "Your times are back the way they were.";
  }
  if (todoId) {
    const todo = (await answerTodo(user, todoId, action, now)).todos.find((t) => t.id === todoId);
    const start = todo ? Date.parse(todo.scheduledAt) : 0;
    if (!todo || action === "done") return "Done. Nice work.";
    if (action === "on_it") return `You're on: ${todo.title} until ${label(start + todo.durationMinutes * MINUTE)}.`;
    if (action === "more") return `Keep going until ${label(start + todo.durationMinutes * MINUTE)}.`;
    if (action === "snooze" && todo.snoozedCount > 0) return `Snoozed. I'll check back at ${label(start)}.`;
    return `Moved to ${label(start)}.`;
  }
  if (!challengeId || !taskId) throw new HttpError(400, "Say which one you mean.");
  if (action === "done") return (await checkInTask(user.id, challengeId, taskId, { realNow: now })).message;
  if (action === "snooze") return snoozeGoal(user, challengeId, taskId, now);
  throw new HttpError(400, "A goal can be done or snoozed.");
}

/** Asks again in a few minutes. The deadline itself never moves. */
async function snoozeGoal(user: Person, challengeId: string, taskId: string, now: Date): Promise<string> {
  const goal = (await activeGoals(user.id, now)).find((c) => c.id === challengeId);
  const task = goal?.today?.tasks.find((t) => t.id === taskId);
  if (!goal || !task) throw new HttpError(404, "Task not found.");
  if (!task.canCheckIn) throw new HttpError(409, "This one is already settled for today.");
  const due = Date.parse(task.dueAt) - goal.clockOffsetMinutes * MINUTE;
  const until = now.getTime() + GOAL_SNOOZE_MINUTES * MINUTE;
  if (task.status === "upcoming" && until >= due) throw new HttpError(409, `No time to snooze: it's due at ${task.dueLabel}. Do it now.`);
  await sql(
    `insert into goal_snoozes (task_id, local_date, until_at) values ($1, $2, $3)
     on conflict (task_id, local_date) do update set until_at = excluded.until_at`,
    [taskId, goal.today!.date, new Date(until)],
  );
  const at = DateTime.fromMillis(until, { zone: user.timezone }).toFormat("h:mm a");
  return `I'll ask again at ${at}. ${task.status === "upcoming" ? `It's still due at ${task.dueLabel}.` : "It counts until midnight."}`;
}

const INBOX: Partial<Record<CheckInView["kind"], string>> = { soon: "todo_reminder", check: "todo_overdue" };
/** Pushed by whatever caused them, or only for devices that have no push. */
const NOT_PUSHED: CheckInView["kind"][] = ["sync", "news", "goal_late", "evening"];

/** Sends each check-in once when its time comes: to iPhones as a push, and the ones worth keeping to the inbox. */
export async function sendCheckIns(now = new Date()): Promise<number> {
  const people = await sql<Person>(
    `select u.id, u.timezone from users u
      where exists (select 1 from todos t where t.user_id = u.id and t.status = 'open' and t.remind_minutes > 0
                       and t.scheduled_at between $1::timestamptz - interval '9 hours' and $1::timestamptz + interval '2 hours')
         or exists (select 1 from challenges c where c.user_id = u.id and c.status = 'active')
         or exists (select 1 from focus_sessions f where f.user_id = u.id and f.ended_at is null)
         or exists (select 1 from day_rebuilds d where d.user_id = u.id and d.created_at > $1::timestamptz - interval '10 minutes')
      limit 5000`,
    [now],
  );
  let sent = 0;
  for (const user of people) {
    try {
      const due = (await checkIns(user, now)).filter((c) => Date.parse(c.at) <= now.getTime() && Date.parse(c.at) > now.getTime() - CHECK_IN_LATE_MS && !NOT_PUSHED.includes(c.kind));
      for (const c of due) {
        const [fresh] = await sql("insert into check_ins_sent (user_id, id, sent_at) values ($1, $2, $3) on conflict do nothing returning id", [user.id, c.id, now]);
        if (!fresh) continue;
        const kind = INBOX[c.kind];
        if (kind) await insertNotification(sql, { userId: user.id, kind, title: c.title, body: c.body });
        await sendPushToUser(user.id, {
          title: c.title,
          body: c.body,
          category: categoryOf(c.actions.map((a) => a.id)),
          data: Object.fromEntries(Object.entries({ path: c.path, todoId: c.todoId, challengeId: c.challengeId, taskId: c.taskId, rebuildId: c.rebuildId }).filter((e): e is [string, string] => !!e[1])),
        });
        sent += 1;
      }
    } catch (error) {
      console.error(`[check-ins] ${user.id} failed: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }
  return sent;
}
