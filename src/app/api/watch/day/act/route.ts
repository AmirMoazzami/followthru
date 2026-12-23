import { requireAuth } from "@/lib/server/auth";
import { act, actSchema } from "@/lib/server/check-ins";
import { readJson, route } from "@/lib/server/http";
import { watchDay } from "@/lib/server/watch-day";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  return Response.json(await watchDay(user, await act(user, await readJson(request, actSchema))));
});
