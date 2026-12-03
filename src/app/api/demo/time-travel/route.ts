import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { buildView, loadOwnedBundle, timeTravel } from "@/lib/server/challenges";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";

const schema = z.object({
  challengeId: idParam,
  to: z.enum(["next_deadline", "next_day", "end"]),
});

/** Demo bets only: moves the bet's own clock forward so penalties, strikes and payouts can be tried in seconds. */
export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  const body = await readJson(request, schema);
  await timeTravel(user.id, body.challengeId, body.to);
  return Response.json({ challenge: buildView(await loadOwnedBundle(user.id, body.challengeId)) });
});
