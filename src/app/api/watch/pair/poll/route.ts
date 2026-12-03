import { z } from "zod";
import { clientIp, readJson, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";
import { idParam } from "@/lib/server/schemas";
import { pollPairing } from "@/lib/server/watch";

const schema = z.object({
  pairingId: idParam,
  pollSecret: z.string().min(20).max(100),
});

export const POST = route(async (request) => {
  await rateLimit(`pair-poll:${clientIp(request)}`, 600, 600);
  const body = await readJson(request, schema);
  return Response.json(await pollPairing(body.pairingId, body.pollSecret));
});
