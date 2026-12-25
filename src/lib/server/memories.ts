import "server-only";
import { DateTime } from "luxon";
import { z } from "zod";
import { LONG_TEXT } from "@/lib/catalog";
import type { MemoryView } from "@/lib/types";
import type { NewMemory } from "./coach";
import { local, type Person } from "./day-settings";
import { iso, sql } from "./db";
import { HttpError } from "./http";
import { newId } from "./ids";

const MAX_MEMORIES = 500;
/** Days until the next check on a struggle: soon at first, then less often. */
const FOLLOW_UP_DAYS = [1, 2, 3, 7];

export const memoryInput = z.object({ body: z.string().trim().min(1, "Write something first").max(LONG_TEXT, "That's too long for one note. Split it in two.") });
export const memoryPatch = z.object({ body: memoryInput.shape.body.optional(), resolved: z.boolean().optional() });

function memoryView(r: Record<string, unknown>): MemoryView {
  return {
    id: String(r.id),
    kind: r.kind === "fact" || r.kind === "struggle" ? r.kind : "note",
    body: String(r.body),
    followUpOn: (r.follow_up_on as string | null) ?? null,
    createdAt: iso(r.created_at)!,
  };
}

export async function listMemories(userId: string): Promise<MemoryView[]> {
  const rows = await sql("select * from memories where user_id = $1 and resolved_at is null order by created_at desc, id desc", [userId]);
  return rows.map(memoryView);
}

/** Null when the same thing is already remembered. */
export async function remember(user: Person, kind: MemoryView["kind"], text: string, now = new Date()): Promise<MemoryView | null> {
  const body = text.trim().slice(0, LONG_TEXT);
  if (body === "") return null;
  const [{ count, known }] = await sql<{ count: number; known: number }>(
    `select count(*)::int as count, (count(*) filter (where lower(body) = lower($2)))::int as known
       from memories where user_id = $1 and resolved_at is null`,
    [user.id, body],
  );
  if (known > 0) return null;
  if (count >= MAX_MEMORIES) throw new HttpError(409, "Your notes are full. Delete some you no longer need.");
  const followUp = kind === "struggle" ? DateTime.fromISO(local(now, user.timezone).date).plus({ days: FOLLOW_UP_DAYS[0] }).toISODate() : null;
  const [row] = await sql(
    "insert into memories (id, user_id, kind, body, follow_up_on, created_at) values ($1, $2, $3, $4, $5, $6) returning *",
    [newId("mem"), user.id, kind, body, followUp, now],
  );
  return memoryView(row);
}

export async function rememberAll(user: Person, items: NewMemory[], now = new Date()): Promise<void> {
  for (const item of items.slice(0, 5)) await remember(user, item.kind, item.text, now);
}

export async function updateMemory(userId: string, id: string, input: z.infer<typeof memoryPatch>): Promise<void> {
  const rows = await sql(
    "update memories set body = coalesce($3, body), resolved_at = case when $4 then now() else resolved_at end where id = $1 and user_id = $2 returning id",
    [id, userId, input.body ?? null, input.resolved === true],
  );
  if (rows.length === 0) throw new HttpError(404, "Note not found.");
}

export async function deleteMemory(userId: string, id: string): Promise<void> {
  const rows = await sql("delete from memories where id = $1 and user_id = $2 returning id", [id, userId]);
  if (rows.length === 0) throw new HttpError(404, "Note not found.");
}

/** The struggle to check on today, moved on to its next date so nobody is asked twice. */
export async function takeFollowUp(user: Person, now: Date): Promise<MemoryView | null> {
  const today = local(now, user.timezone).date;
  const [row] = await sql<{ id: string; follow_ups: number }>(
    `select * from memories where user_id = $1 and kind = 'struggle' and resolved_at is null and follow_up_on <= $2
      order by follow_up_on, created_at limit 1`,
    [user.id, today],
  );
  if (!row) return null;
  const days = FOLLOW_UP_DAYS[Math.min(row.follow_ups + 1, FOLLOW_UP_DAYS.length - 1)];
  await sql("update memories set follow_ups = follow_ups + 1, follow_up_on = $2 where id = $1", [
    row.id,
    DateTime.fromISO(today).plus({ days }).toISODate(),
  ]);
  return memoryView(row);
}

/** What the AI gets to see: struggles always, then the newest notes, plus older ones that share a word with the question. */
export async function recall(userId: string, about = ""): Promise<{ ref: string; memory: MemoryView }[]> {
  const all = await listMemories(userId);
  const asked = new Set(about.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
  return all
    .filter((m, i) => i < 80 || m.kind === "struggle" || (m.body.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).some((w) => asked.has(w)))
    .slice(0, 150)
    .map((memory, i) => ({ ref: `m${i + 1}`, memory }));
}

const EXCERPT = 1000;

/** A long note shows the AI its beginning, or the place where it is about what was asked. */
export function excerpt(body: string, about: string): string {
  if (body.length <= EXCERPT) return body;
  const lower = body.toLowerCase();
  const found = (about.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).map((w) => lower.indexOf(w)).filter((at) => at > EXCERPT / 2);
  const start = found.length === 0 ? 0 : Math.max(0, Math.min(...found) - EXCERPT / 4);
  return `${start > 0 ? "…" : ""}${body.slice(start, start + EXCERPT)}…`;
}

export function describeMemories(items: { ref: string; memory: MemoryView }[], about = ""): string {
  if (items.length === 0) return "Nothing remembered yet.";
  return items.map(({ ref, memory }) => `${ref} (${memory.kind}, ${memory.createdAt.slice(0, 10)}): ${excerpt(memory.body, about)}`).join("\n");
}
