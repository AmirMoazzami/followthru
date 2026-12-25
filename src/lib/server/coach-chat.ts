import "server-only";
import type { CoachMessageView } from "@/lib/types";
import { buildView, coachCheckIn, loadLiveBundles } from "./challenges";
import type { ChatTurn } from "./ai";
import { coachFeedback, coachReply, coachWarning, type CoachContext } from "./coach";
import { coachFor } from "./ai-choice";
import { local, type Person } from "./day-settings";
import { iso, sql } from "./db";
import { focusToday, logSaid, noGoFacts, noGoList } from "./focus";
import { DateTime } from "luxon";
import { newId } from "./ids";
import { listJournal } from "./journal";
import { describeMemories, recall, rememberAll, updateMemory } from "./memories";
import { coachRecord } from "./profile";
import { rateLimit } from "./rate-limit";
import { listTodos } from "./todos";

export function mapCoachMessage(r: Record<string, unknown>): CoachMessageView {
  return {
    id: String(r.id),
    role: r.role === "assistant" ? "assistant" : "user",
    content: String(r.content),
    kind: r.kind === "checkin" || r.kind === "feedback" || r.kind === "followup" || r.kind === "warning" ? r.kind : "chat",
    createdAt: iso(r.created_at)!,
  };
}

export async function coachHistory(userId: string): Promise<CoachMessageView[]> {
  const rows = await sql(
    "select * from coach_messages where user_id = $1 order by created_at desc, id desc limit 60",
    [userId],
  );
  return rows.reverse().map(mapCoachMessage);
}

type CoachUser = Person & { name: string };

/** The beginning and the end, where people tend to say what it comes down to. */
export const shorten = (text: string, most: number) => (text.length <= most ? text : `${text.slice(0, most * 0.6)} […] ${text.slice(-most * 0.4)}`);

/** Everything the coach knows: goals and money, today's plan, recent journal entries, and what it remembers. */
async function coachContext(user: CoachUser, about: string, now: Date) {
  const [bundles, todos, journal, memories, noGo, focus, record] = await Promise.all([
    loadLiveBundles(user.id, now),
    listTodos(user, now),
    listJournal(user.id),
    recall(user.id, about),
    noGoList(user, now),
    focusToday(user, now),
    coachRecord(user.id, now),
  ]);
  const active = noGo.filter((n) => n.active);
  const { endOfDay } = local(now, user.timezone);
  const today = todos.filter((t) => t.status === "done" || Date.parse(t.scheduledAt) <= endOfDay);
  const clock = (at: string) => DateTime.fromISO(at, { zone: user.timezone }).toFormat("h:mm a");
  const progress = (t: (typeof today)[number]) => {
    if (t.status === "done") return "done";
    const start = Date.parse(t.scheduledAt);
    const end = new Date(start + t.durationMinutes * 60_000).toISOString();
    if (start > now.getTime()) return `not started yet, planned for ${clock(t.scheduledAt)}`;
    return Date.parse(end) > now.getTime() ? `happening now, until ${clock(end)}` : `not done, its time ended at ${clock(end)}`;
  };
  const since = DateTime.fromJSDate(now, { zone: user.timezone }).minus({ days: 3 }).toISODate()!;
  const life = [
    `Today's to-dos: ${today.map((t) => `${t.title} (${progress(t)}${t.status !== "done" && t.postponedCount ? `, moved ${t.postponedCount}x` : ""})`).join("; ") || "none planned"}.`,
    focus.text,
    ...(record ? [record.text] : []),
    `No-go list, worst first: ${active.slice(0, 10).map((n) => `${n.label} (${noGoFacts(n)}${n.instead ? `, their plan for it: ${n.instead}` : ""})`).join("; ") || "empty"}.`,
    ...journal
      .filter((e) => e.date >= since)
      .slice(0, 4)
      .map((e) => `Journal ${e.date}${e.mood ? `, mood ${e.mood} of 5` : ""}: ${shorten(e.body, 6000)}`),
    `What you remember about them:\n${describeMemories(memories, about)}`,
  ].join("\n");
  const ctx: CoachContext = {
    userId: user.id,
    userName: user.name,
    timezone: user.timezone,
    challenges: bundles.map((b) => buildView(b, now)),
    now,
    life,
    todos: today.filter((t) => t.status === "open").map((t) => ({ title: t.title, at: clock(t.scheduledAt) })),
    lastWin: record?.lastWin,
    noGo: active.map((n) => ({ label: n.label, facts: noGoFacts(n), instead: n.instead })),
  };
  return { ctx, today, memories, slips: focus.slips };
}

export async function coachSays(userId: string, kind: "feedback" | "followup" | "warning", text: string, now = new Date()): Promise<CoachMessageView> {
  const [row] = await sql(
    "insert into coach_messages (id, user_id, role, content, kind, created_at) values ($1, $2, 'assistant', $3, $4, $5) returning *",
    [newId("msg"), userId, text, kind, now],
  );
  return mapCoachMessage(row);
}

/** How today is going, whenever the user asks and once every evening. */
export async function giveFeedback(user: CoachUser, now = new Date()): Promise<CoachMessageView> {
  const { ctx, today, memories, slips } = await coachContext(user, "", now);
  const goalTasks = ctx.challenges.flatMap((c) => (c.status === "active" ? (c.today?.tasks ?? []) : [])).filter((t) => t.kind === "task");
  const { text } = await coachFeedback(ctx, {
    done: [...today.filter((t) => t.status === "done"), ...goalTasks.filter((t) => t.status === "done" || t.status === "late")].map((t) => t.title),
    open: [...today.filter((t) => t.status === "open"), ...goalTasks.filter((t) => ["upcoming", "overdue", "missed"].includes(t.status))].map((t) => t.title),
    moved: today.reduce((sum, t) => sum + t.postponedCount, 0),
    struggles: memories.filter((m) => m.memory.kind === "struggle").map((m) => m.memory.body),
    slips,
  });
  return coachSays(user.id, "feedback", text, now);
}

/** Before the day gets going: what to stay clear of. */
export async function giveWarning(user: CoachUser, now = new Date()): Promise<CoachMessageView> {
  const { ctx } = await coachContext(user, "", now);
  return coachSays(user.id, "warning", await coachWarning(ctx), now);
}

export async function handleCoachMessage(
  user: CoachUser,
  message: string,
  checkin: boolean,
  now = new Date(),
) {
  await rateLimit(
    `coach:${user.id}`,
    (await coachFor(user.id)) === "builtin" ? 300 : 60,
    86_400,
    "You've talked to your coach a lot today. Go do the work and come back tomorrow.",
  );
  const checkedIn = checkin ? await coachCheckIn(user.id, now) : 0;
  const { ctx, memories } = await coachContext(user, message, now);
  const history = (
    await sql<{ role: string; content: string }>(
      "select role, content from coach_messages where user_id = $1 order by created_at desc, id desc limit 12",
      [user.id],
    )
  )
    .reverse()
    .map((r): ChatTurn => ({ role: r.role === "assistant" ? "assistant" : "user", content: shorten(r.content, 4000) }));
  const reply = await coachReply(ctx, history, message, checkin ? "checkin" : "chat");
  await rememberAll(user, reply.remember, now);
  await logSaid(user, reply.distracted, now);
  for (const ref of reply.better) {
    const hit = memories.find((m) => m.ref === ref && m.memory.kind === "struggle");
    if (hit) await updateMemory(user.id, hit.memory.id, { resolved: true });
  }
  const kind = checkin ? "checkin" : "chat";
  const userRows = await sql(
    "insert into coach_messages (id, user_id, role, content, kind, created_at) values ($1, $2, 'user', $3, $4, $5) returning *",
    [newId("msg"), user.id, message, kind, now],
  );
  const replyRows = await sql(
    `insert into coach_messages (id, user_id, role, content, kind, created_at)
     values ($1, $2, 'assistant', $3, $4, $5) returning *`,
    [newId("msg"), user.id, reply.text, kind, new Date(now.getTime() + 1)],
  );
  return {
    userMessage: mapCoachMessage(userRows[0]),
    reply: mapCoachMessage(replyRows[0]),
    provider: reply.provider,
    checkedIn,
  };
}
