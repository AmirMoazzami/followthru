import { requireAuth } from "@/lib/server/auth";
import { focusView, startFocus, startFocusSchema } from "@/lib/server/focus";
import { readJson, route } from "@/lib/server/http";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json(await focusView(user));
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json(await startFocus(user, await readJson(request, startFocusSchema)), { status: 201 });
});
