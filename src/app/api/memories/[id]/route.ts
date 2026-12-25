import { requireAuth } from "@/lib/server/auth";
import { LONG_BODY, readJson, route } from "@/lib/server/http";
import { deleteMemory, memoryPatch, updateMemory } from "@/lib/server/memories";
import { idParam } from "@/lib/server/schemas";

type Context = { params: Promise<{ id: string }> };

export const PATCH = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  await updateMemory(user.id, idParam.parse((await params).id), await readJson(request, memoryPatch, LONG_BODY));
  return Response.json({ ok: true });
});

export const DELETE = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  await deleteMemory(user.id, idParam.parse((await params).id));
  return Response.json({ ok: true });
});
