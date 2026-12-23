import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { createJournalEntry, journalSchema, listJournal } from "@/lib/server/journal";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json({ entries: await listJournal(user.id) });
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json({ entry: await createJournalEntry(user, await readJson(request, journalSchema)) }, { status: 201 });
});
