import { requireAuth } from "@/lib/server/auth";
import { addNoGo, noGoSchema } from "@/lib/server/focus";
import { readJson, route } from "@/lib/server/http";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  await addNoGo(user, await readJson(request, noGoSchema));
  return Response.json({ ok: true }, { status: 201 });
});
