import { requireAuth } from "@/lib/server/auth";
import { LONG_BODY, readJson, route } from "@/lib/server/http";
import { deleteJournalEntry, journalSchema, updateJournalEntry } from "@/lib/server/journal";
import { idParam } from "@/lib/server/schemas";

type Context = { params: Promise<{ id: string }> };

export const PATCH = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  const id = idParam.parse((await params).id);
  return Response.json({ entry: await updateJournalEntry(user.id, id, await readJson(request, journalSchema, LONG_BODY)) });
});

export const DELETE = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  await deleteJournalEntry(user.id, idParam.parse((await params).id));
  return Response.json({ ok: true });
});
