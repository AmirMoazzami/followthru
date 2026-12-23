import { requireAuth } from "@/lib/server/auth";
import { route } from "@/lib/server/http";
import { catchUp } from "@/lib/server/todos";
import { watchDay } from "@/lib/server/watch-day";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  // The watch looks when a check-in rings, so anything missed is fitted in again first.
  await catchUp(user);
  return Response.json(await watchDay(user));
});
