import { requireAuth } from "@/lib/server/auth";
import { route } from "@/lib/server/http";
import { watchOptions } from "@/lib/server/watch";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  return Response.json(watchOptions(user));
});
