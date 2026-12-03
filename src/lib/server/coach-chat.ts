import "server-only";
import type { CoachMessageView } from "@/lib/types";
import { buildView, coachCheckIn, loadLiveBundles } from "./challenges";
import { coachReply, type ChatTurn } from "./coach";
import { coachProvider } from "./config";
import { iso, sql } from "./db";
import { newId } from "./ids";
import { rateLimit } from "./rate-limit";

export function mapCoachMessage(r: Record<string, unknown>): CoachMessageView {
  return {
    id: String(r.id),
    role: r.role === "assistant" ? "assistant" : "user",
    content: String(r.content),
    kind: r.kind === "checkin" ? "checkin" : "chat",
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

export async function handleCoachMessage(
  user: { id: string; name: string; timezone: string },
  message: string,
  checkin: boolean,
) {
  await rateLimit(
    `coach:${user.id}`,
    coachProvider() === "builtin" ? 300 : 60,
    86_400,
    "You've talked to your coach a lot today. Go do the work and come back tomorrow.",
  );
  const now = new Date();
  const checkedIn = checkin ? await coachCheckIn(user.id, now) : 0;
  const bundles = await loadLiveBundles(user.id, now);
  const history = (
    await sql<{ role: string; content: string }>(
      "select role, content from coach_messages where user_id = $1 order by created_at desc, id desc limit 12",
      [user.id],
    )
  )
    .reverse()
    .map((r): ChatTurn => ({ role: r.role === "assistant" ? "assistant" : "user", content: r.content }));
  const reply = await coachReply(
    { userName: user.name, timezone: user.timezone, challenges: bundles.map((b) => buildView(b, now)), now },
    history,
    message,
    checkin ? "checkin" : "chat",
  );
  const kind = checkin ? "checkin" : "chat";
  const userRows = await sql(
    "insert into coach_messages (id, user_id, role, content, kind) values ($1, $2, 'user', $3, $4) returning *",
    [newId("msg"), user.id, message, kind],
  );
  const replyRows = await sql(
    `insert into coach_messages (id, user_id, role, content, kind, created_at)
     values ($1, $2, 'assistant', $3, $4, now() + interval '1 millisecond') returning *`,
    [newId("msg"), user.id, reply.text, kind],
  );
  return {
    userMessage: mapCoachMessage(userRows[0]),
    reply: mapCoachMessage(replyRows[0]),
    provider: reply.provider,
    checkedIn,
  };
}
