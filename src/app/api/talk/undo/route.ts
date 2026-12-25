import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";
import { undoTalk } from "@/lib/server/talk";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  await undoTalk(user.id, (await readJson(request, z.object({ id: idParam }))).id);
  return Response.json({ ok: true });
});
