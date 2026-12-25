import { requireAuth } from "@/lib/server/auth";
import { HttpError, LONG_BODY, readJson, route } from "@/lib/server/http";
import { listMemories, memoryInput, remember } from "@/lib/server/memories";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json({ memories: await listMemories(user.id) });
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  const memory = await remember(user, "note", (await readJson(request, memoryInput, LONG_BODY)).body);
  if (!memory) throw new HttpError(409, "You already have that note.");
  return Response.json({ memory }, { status: 201 });
});
