import { affirmationPatch, deleteAffirmation, updateAffirmation } from "@/lib/server/affirmations";
import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";

type Context = { params: Promise<{ id: string }> };

export const PATCH = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  await updateAffirmation(user.id, idParam.parse((await params).id), await readJson(request, affirmationPatch));
  return Response.json({ ok: true });
});

export const DELETE = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  await deleteAffirmation(user.id, idParam.parse((await params).id));
  return Response.json({ ok: true });
});
