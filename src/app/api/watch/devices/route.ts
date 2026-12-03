import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";
import { listWatches, revokeWatch } from "@/lib/server/watch";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json({ devices: await listWatches(user.id) });
});

const revokeSchema = z.object({ id: idParam });

export const DELETE = route(async (request) => {
  const { user } = await requireAuth(request);
  const body = await readJson(request, revokeSchema);
  await revokeWatch(user.id, body.id);
  return Response.json({ ok: true });
});
