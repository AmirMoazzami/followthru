import "server-only";
import { DateTime } from "luxon";
import { z } from "zod";
import { LONG_TEXT } from "@/lib/catalog";
import type { JournalEntryView } from "@/lib/types";
import { iso, sql } from "./db";
import { HttpError } from "./http";
import { newId } from "./ids";

export const journalSchema = z.object({
  body: z.string().trim().min(1, "Write something first").max(LONG_TEXT, "That's too long for one entry. Split it in two."),
  mood: z.number().int().min(1).max(5).nullable().default(null),
});

function entryView(r: Record<string, unknown>): JournalEntryView {
  return {
    id: String(r.id),
    date: String(r.local_date),
    mood: (r.mood as number | null) ?? null,
    body: String(r.body),
    createdAt: iso(r.created_at)!,
  };
}

export async function listJournal(userId: string): Promise<JournalEntryView[]> {
  const rows = await sql(
    "select * from journal_entries where user_id = $1 order by local_date desc, created_at desc, id desc limit 100",
    [userId],
  );
  return rows.map(entryView);
}

export async function createJournalEntry(
  user: { id: string; timezone: string },
  input: z.infer<typeof journalSchema>,
  now = new Date(),
): Promise<JournalEntryView> {
  const [row] = await sql(
    "insert into journal_entries (id, user_id, local_date, mood, body) values ($1, $2, $3, $4, $5) returning *",
    [newId("jrn"), user.id, DateTime.fromJSDate(now, { zone: user.timezone }).toISODate(), input.mood, input.body],
  );
  return entryView(row);
}

export async function updateJournalEntry(userId: string, id: string, input: z.infer<typeof journalSchema>): Promise<JournalEntryView> {
  const [row] = await sql(
    "update journal_entries set body = $3, mood = $4, updated_at = now() where id = $1 and user_id = $2 returning *",
    [id, userId, input.body, input.mood],
  );
  if (!row) throw new HttpError(404, "Entry not found.");
  return entryView(row);
}

export async function deleteJournalEntry(userId: string, id: string): Promise<void> {
  const rows = await sql("delete from journal_entries where id = $1 and user_id = $2 returning id", [id, userId]);
  if (rows.length === 0) throw new HttpError(404, "Entry not found.");
}
