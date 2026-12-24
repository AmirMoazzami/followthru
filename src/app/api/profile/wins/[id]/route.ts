import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { showWin, winPatch } from "@/lib/server/profile";
import { idParam } from "@/lib/server/schemas";

type Context = { params: Promise<{ id: string }> };

export const PATCH = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  const id = idParam.parse((await params).id);
  const { show } = await readJson(request, winPatch);
  return Response.json(await showWin(user.id, id, show));
});
