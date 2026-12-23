import { requireAuth } from "@/lib/server/auth";
import { finishFocus, finishFocusSchema } from "@/lib/server/focus";
import { readJson, route } from "@/lib/server/http";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json(await finishFocus(user, await readJson(request, finishFocusSchema)));
});
