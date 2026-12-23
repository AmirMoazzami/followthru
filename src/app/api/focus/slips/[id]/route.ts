import { requireAuth } from "@/lib/server/auth";
import { slipPatch, undoSlips, updateSlip } from "@/lib/server/focus";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";

type Context = { params: Promise<{ id: string }> };

export const PATCH = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  await updateSlip(user.id, idParam.parse((await params).id), await readJson(request, slipPatch));
  return Response.json({ ok: true });
});

export const DELETE = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  await undoSlips(user.id, [idParam.parse((await params).id)]);
  return Response.json({ ok: true });
});
