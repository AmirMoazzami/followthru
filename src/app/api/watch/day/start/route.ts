import { requireAuth } from "@/lib/server/auth";
import { startMessage } from "@/lib/server/check-ins";
import { route } from "@/lib/server/http";
import { startDay } from "@/lib/server/todos";
import { watchDay } from "@/lib/server/watch-day";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  return Response.json(await watchDay(user, startMessage(await startDay(user))));
});
