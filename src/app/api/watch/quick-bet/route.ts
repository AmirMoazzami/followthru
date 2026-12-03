import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";
import { quickBetSchema } from "@/lib/server/schemas";
import { quickBet } from "@/lib/server/watch";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  await rateLimit(`create:${user.id}`, 20, 3600);
  const body = await readJson(request, quickBetSchema);
  return Response.json(await quickBet(user, body));
});
