import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { buildView, checkInTask, loadOwnedBundle } from "@/lib/server/challenges";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";

type Context = { params: Promise<{ id: string }> };

const schema = z.object({
  taskId: idParam,
  note: z.string().trim().max(280).optional(),
});

export const POST = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  const id = idParam.parse((await params).id);
  const body = await readJson(request, schema);
  const result = await checkInTask(user.id, id, body.taskId, { note: body.note || undefined });
  const bundle = await loadOwnedBundle(user.id, id);
  return Response.json({ result, challenge: buildView(bundle) });
});
