import "server-only";
import { DateTime } from "luxon";
import { z } from "zod";
import { likelyAt, nameInPublic, tidyDistraction } from "@/lib/distractions";
import { plural } from "@/lib/format";
import type { FocusResult, FocusSessionView, FocusView, NoGoView } from "@/lib/types";
import { local, type Person } from "./day-settings";
import { iso, sql, type Query } from "./db";
import { HttpError } from "./http";
import { newId } from "./ids";
import { rateLimit } from "./rate-limit";
import { idParam } from "./schemas";
import { answerTodo, listTodos, updateTodo } from "./todos";

const MINUTE = 60_000;
const DAY_MS = 86_400_000;
const LOOK_BACK_DAYS = 30;
const MAX_NO_GOS = 60;
/** Nobody pressed stop: after this long over time, the block counts as ended when it was planned to. */
const OVERRUN_MINUTES = 60;
/** A slip counts for this many minutes when ranking, on top of the time it took. */
const SLIP_WEIGHT = 5;
const WINDOW_HOURS = 3;

const what = z.string().trim().min(1, "Say what got you").max(60).transform(tidyDistraction).refine((v) => v.length > 0, "Say what got you");
const instead = z.string().trim().max(140);

export const startFocusSchema = z.object({
  title: z.string().trim().max(120).default(""),
  minutes: z.number().int().min(5).max(240),
  todoId: idParam.optional(),
});
export const finishFocusSchema = z.object({ id: idParam, done: z.boolean().default(false) });
export const slipSchema = z.object({ what, minutes: z.number().int().min(0).max(480).default(0) });
export const slipPatch = z.object({ minutes: z.number().int().min(0).max(480) });
export const noGoSchema = z.object({ what, instead: instead.default("") });
export const noGoPatch = z.object({ instead });

type SessionRow = { id: string; title: string; todo_id: string | null; planned_minutes: number; started_at: unknown; ended_at: unknown };
type SlipRow = { id: string; pitfall_id: string; session_id: string | null; label: string; minutes_lost: number; at: unknown; timed: boolean };

const millis = (value: unknown) => Date.parse(iso(value)!);

async function openSession(user: Person, now: Date): Promise<FocusSessionView | null> {
  await sql(
    `update focus_sessions set ended_at = started_at + make_interval(mins => planned_minutes)
      where user_id = $1 and ended_at is null and started_at + make_interval(mins => planned_minutes + $3::int) < $2`,
    [user.id, now, OVERRUN_MINUTES],
  );
  const [row] = await sql<SessionRow>("select * from focus_sessions where user_id = $1 and ended_at is null", [user.id]);
  return row ? sessionView(row) : null;
}

async function sessionView(row: SessionRow): Promise<FocusSessionView> {
  const slips = await sql<SlipRow>("select s.*, p.label from slips s join pitfalls p on p.id = s.pitfall_id where s.session_id = $1 order by s.at, s.id", [row.id]);
  const start = millis(row.started_at);
  return {
    id: row.id,
    title: row.title,
    todoId: row.todo_id,
    plannedMinutes: row.planned_minutes,
    startedAt: new Date(start).toISOString(),
    endsAt: new Date(start + row.planned_minutes * MINUTE).toISOString(),
    slips: slips.map((s) => ({ id: s.id, label: s.label, minutes: s.minutes_lost, at: iso(s.at)! })),
  };
}

const hourLabel = (hour: number) => DateTime.fromObject({ hour: hour % 24 }).toFormat("h a");

/** The part of the day most slips fall in, once there are enough to call it a pattern. */
export function usualHours(times: number[], zone: string): [number, number] | null {
  if (times.length < 3) return null;
  const hours = times.map((t) => DateTime.fromMillis(t, { zone }).hour);
  let best: number[] = [];
  for (let from = 0; from <= 24 - WINDOW_HOURS; from += 1) {
    const inside = hours.filter((h) => h >= from && h < from + WINDOW_HOURS);
    if (inside.length > best.length) best = inside;
  }
  return best.length >= hours.length * 0.6 ? [Math.min(...best), Math.max(...best) + 1] : null;
}

/** What pulls this person away, worst first. */
export async function noGoList(user: Person, now = new Date()): Promise<NoGoView[]> {
  const [rows, slips] = await Promise.all([
    sql<{ id: string; label: string; instead: string; pinned: boolean; created_at: unknown }>("select * from pitfalls where user_id = $1 order by created_at desc, id", [user.id]),
    sql<{ pitfall_id: string; minutes_lost: number; at: unknown; timed: boolean }>("select pitfall_id, minutes_lost, at, timed from slips where user_id = $1 and at > $2 and at <= $3", [
      user.id,
      new Date(now.getTime() - LOOK_BACK_DAYS * DAY_MS),
      now,
    ]),
  ]);
  const list = rows.map((r): NoGoView => {
    const mine = slips.filter((s) => s.pitfall_id === r.id);
    const hours = usualHours(mine.filter((s) => s.timed).map((s) => millis(s.at)), user.timezone);
    return {
      id: r.id,
      label: r.label,
      instead: r.instead,
      times: mine.length,
      minutesLost: mine.reduce((sum, s) => sum + s.minutes_lost, 0),
      hours,
      usually: hours && `between ${hourLabel(hours[0])} and ${hourLabel(hours[1])}`,
      active: r.pinned || mine.length > 0,
      createdAt: iso(r.created_at)!,
    };
  });
  const weight = (n: NoGoView) => n.minutesLost + n.times * SLIP_WEIGHT;
  return list.sort((a, b) => weight(b) - weight(a));
}

export async function focusView(user: Person, now = new Date()): Promise<FocusView> {
  const session = await openSession(user, now);
  const [noGo, [week]] = await Promise.all([
    noGoList(user, now),
    sql<{ sessions: number; minutes: number; lost: number }>(
      `select count(*)::int as sessions, coalesce(sum(greatest(0, extract(epoch from (f.ended_at - f.started_at)) / 60 - f.lost)), 0)::int as minutes,
              coalesce(sum(f.lost), 0)::int as lost
         from (select s.*, (select coalesce(sum(minutes_lost), 0) from slips where session_id = s.id) as lost
                 from focus_sessions s where s.user_id = $1 and s.ended_at is not null and s.started_at > $2) f`,
      [user.id, new Date(now.getTime() - 7 * DAY_MS)],
    ),
  ]);
  return { session, noGo, week };
}

/** Begins a block. Whatever was still running ends here. */
export async function startFocus(user: Person, input: z.infer<typeof startFocusSchema>, now = new Date()): Promise<FocusView> {
  await rateLimit(`focus:${user.id}`, 100, 86_400);
  let title = input.title || "Focus time";
  if (input.todoId) {
    const todo = (await answerTodo(user, input.todoId, "on_it", now)).todos.find((t) => t.id === input.todoId);
    if (!todo) throw new HttpError(404, "To-do not found.");
    title = todo.title;
    // The box in the plan lasts at least as long as the block, so the day isn't rearranged halfway through it.
    const needed = Math.ceil((now.getTime() + input.minutes * MINUTE - Date.parse(todo.scheduledAt)) / (5 * MINUTE)) * 5;
    if (needed > todo.durationMinutes && needed <= 480) {
      await updateTodo(user, todo.id, { durationMinutes: needed }, now);
      // Again with the new length, so what comes after it makes room.
      await answerTodo(user, todo.id, "on_it", now);
    }
  }
  const open = await openSession(user, now);
  if (open) await endSession(user.id, open, now);
  const [started] = await sql(
    `insert into focus_sessions (id, user_id, title, todo_id, planned_minutes, started_at) values ($1, $2, $3, $4, $5, $6)
     on conflict do nothing returning id`,
    [newId("foc"), user.id, title, input.todoId ?? null, input.minutes, now],
  );
  if (!started) throw new HttpError(409, "A focus block is already running.");
  return focusView(user, now);
}

async function endSession(userId: string, session: FocusSessionView, now: Date): Promise<boolean> {
  const rows = await sql("update focus_sessions set ended_at = greatest($3::timestamptz, started_at) where id = $1 and user_id = $2 and ended_at is null returning id", [
    session.id,
    userId,
    now,
  ]);
  return rows.length > 0;
}

/** Ends a block and says honestly how it went. */
export async function finishFocus(user: Person, input: z.infer<typeof finishFocusSchema>, now = new Date()): Promise<FocusResult> {
  const session = await openSession(user, now);
  if (!session || session.id !== input.id || !(await endSession(user.id, session, now))) throw new HttpError(409, "This block has already ended.");
  if (input.done && session.todoId) {
    const open = (await listTodos(user, now)).some((t) => t.id === session.todoId && t.status === "open");
    if (open) await updateTodo(user, session.todoId, { done: true }, now);
  }
  const total = Math.round((now.getTime() - Date.parse(session.startedAt)) / MINUTE);
  const lost = Math.min(total, session.slips.reduce((sum, s) => sum + s.minutes, 0));
  const noGo = await noGoList(user, now);
  return { minutes: total - lost, lost, slips: session.slips.length, feedback: blockFeedback(session, total, lost, noGo) };
}

function blockFeedback(session: FocusSessionView, total: number, lost: number, noGo: NoGoView[]): string {
  if (session.slips.length === 0) return total < 1 ? "Stopped before it began. Start again when you're ready." : `${plural(total, "minute")} on ${session.title} and nothing pulled you away. That's how goals get done.`;
  const by = new Map<string, number>();
  for (const s of session.slips) by.set(s.label, (by.get(s.label) ?? 0) + s.minutes + SLIP_WEIGHT);
  const [worst] = [...by].sort((a, b) => b[1] - a[1])[0];
  const known = noGo.find((n) => n.label === worst);
  const pattern = known && known.times > 1 ? ` That's ${known.times} times in 30 days${known.usually ? `, mostly ${known.usually}` : ""}.` : "";
  const next = known?.instead ? ` Your plan for it: ${known.instead}` : " Decide now how you'll keep it away next time.";
  const kept = total < 1 ? "" : `${total - lost} of ${plural(total, "minute")} on ${session.title}. `;
  return `${kept}${worst} got you.${pattern}${next}`;
}

async function findOrAdd(user: Person, label: string, now: Date): Promise<{ id: string; label: string }> {
  const [known] = await sql<{ id: string; label: string }>("select id, label from pitfalls where user_id = $1 and lower(label) = lower($2)", [user.id, label]);
  if (known) return known;
  const [{ count }] = await sql<{ count: number }>("select count(*)::int as count from pitfalls where user_id = $1", [user.id]);
  if (count >= MAX_NO_GOS) throw new HttpError(409, "Your no-go list is full. Take something off it first.");
  const [row] = await sql<{ id: string; label: string }>(
    `insert into pitfalls (id, user_id, label, created_at) values ($1, $2, $3, $4)
     on conflict (user_id, lower(label)) do update set label = pitfalls.label returning id, label`,
    [newId("pit"), user.id, label, now],
  );
  return row;
}

/** Something pulled them away. It goes on the no-go list, and on the running block if there is one. */
export async function logSlip(user: Person, input: z.infer<typeof slipSchema>, now = new Date(), mentioned = false): Promise<{ id: string; label: string }> {
  await rateLimit(`slips:${user.id}`, 200, 86_400);
  const session = await openSession(user, now);
  const pitfall = await findOrAdd(user, input.what, now);
  const id = newId("slp");
  await sql("insert into slips (id, user_id, pitfall_id, session_id, minutes_lost, at, timed) values ($1, $2, $3, $4, $5, $6, $7)", [
    id, user.id, pitfall.id, session?.id ?? null, input.minutes, now, !mentioned || session !== null,
  ]);
  return { id, label: pitfall.label };
}

/** How long it took, once they know. */
export async function updateSlip(userId: string, id: string, input: z.infer<typeof slipPatch>): Promise<void> {
  const rows = await sql("update slips set minutes_lost = $3 where id = $1 and user_id = $2 returning id", [id, userId, input.minutes]);
  if (rows.length === 0) throw new HttpError(404, "That's no longer on your list.");
}

/** From a chat or the journal, so the time is only known during a block. Anything that doesn't fit is left out. */
export async function logSaid(user: Person, said: { by: string; minutes: number | null }[], now: Date): Promise<{ id: string; label: string }[]> {
  const logged = [];
  for (const { by, minutes } of said.slice(0, 5)) {
    const input = slipSchema.safeParse({ what: by, minutes: Math.min(480, Math.max(0, Math.round(minutes ?? 0))) });
    if (input.success) logged.push(await logSlip(user, input.data, now, true));
  }
  return logged;
}

export async function undoSlips(userId: string, ids: string[], q: Query = sql): Promise<void> {
  const rows = await q<{ pitfall_id: string }>("delete from slips where user_id = $1 and id = any($2::text[]) returning pitfall_id", [userId, ids]);
  // Only on the list because of that slip, so it goes too.
  await q(
    `delete from pitfalls p where user_id = $1 and id = any($2::text[]) and not pinned and instead = ''
        and not exists (select 1 from slips where pitfall_id = p.id)`,
    [userId, rows.map((r) => r.pitfall_id)],
  );
}

export async function addNoGo(user: Person, input: z.infer<typeof noGoSchema>, now = new Date()): Promise<void> {
  const { id } = await findOrAdd(user, input.what, now);
  await sql("update pitfalls set pinned = true, instead = case when $2 = '' then instead else $2 end where id = $1", [id, input.instead]);
}

export async function updateNoGo(userId: string, id: string, input: z.infer<typeof noGoPatch>): Promise<void> {
  const rows = await sql("update pitfalls set instead = $3 where id = $1 and user_id = $2 returning id", [id, userId, input.instead]);
  if (rows.length === 0) throw new HttpError(404, "That's no longer on your list.");
}

/** Forgets it, along with every time it happened. */
export async function deleteNoGo(userId: string, id: string): Promise<void> {
  const rows = await sql("delete from pitfalls where id = $1 and user_id = $2 returning id", [id, userId]);
  if (rows.length === 0) throw new HttpError(404, "That's no longer on your list.");
}

/** One line for a notification at `at`: the thing that usually gets them around then, or their worst. */
export function watchOut(noGo: NoGoView[], at: number, zone: string): string {
  const [next] = likelyAt(noGo, DateTime.fromMillis(at, { zone }).hour);
  if (!next) return "";
  return nameInPublic(next.label) ? ` Watch out for ${next.label}.` : " Check your no-go list first.";
}

export const noGoFacts = (n: NoGoView) =>
  [
    n.times > 0 ? `${plural(n.times, "time")} in 30 days` : "on the list, no slips in 30 days",
    ...(n.minutesLost > 0 ? [`${n.minutesLost} min lost`] : []),
    ...(n.usually ? [`mostly ${n.usually}`] : []),
  ].join(", ");

/** Today's blocks and slips, for the coach. */
export async function focusToday(user: Person, now: Date): Promise<{ blocks: number; slips: string[]; text: string }> {
  const since = new Date(local(now, user.timezone).startOfDay);
  const [sessions, slips] = await Promise.all([
    sql<SessionRow>("select * from focus_sessions where user_id = $1 and started_at between $2 and $3 order by started_at", [user.id, since, now]),
    sql<SlipRow>("select s.*, p.label from slips s join pitfalls p on p.id = s.pitfall_id where s.user_id = $1 and s.at between $2 and $3 order by s.at", [user.id, since, now]),
  ]);
  const clock = (value: unknown) => DateTime.fromMillis(millis(value), { zone: user.timezone }).toFormat("h:mm a");
  const said = slips.map((s) => `${s.label}${s.minutes_lost ? ` (${s.minutes_lost} min)` : ""}`);
  const blocks = sessions.map((s) => `${s.title} from ${clock(s.started_at)} ${s.ended_at ? `to ${clock(s.ended_at)}` : `(running, ${s.planned_minutes} min planned)`}`);
  const text = [
    `Focus blocks today: ${blocks.join("; ") || "none"}.`,
    `Got distracted today by: ${slips.map((s, i) => `${said[i]} ${s.timed ? `at ${clock(s.at)}` : "(mentioned later, time not known)"}`).join("; ") || "nothing they reported"}.`,
  ].join(" ");
  return { blocks: sessions.length, slips: said, text };
}
