import { requireAuth } from "@/lib/server/auth";
import { route } from "@/lib/server/http";
import { startDay } from "@/lib/server/todos";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json(await startDay(user));
});
