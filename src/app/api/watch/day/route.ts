import { requireAuth } from "@/lib/server/auth";
import { route } from "@/lib/server/http";
import { watchDay } from "@/lib/server/watch-day";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  return Response.json(await watchDay(user));
});
