import { z } from "zod";
import { clientIp, readJson, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";
import { startPairing } from "@/lib/server/watch";

const schema = z.object({
  platform: z.enum(["watchos", "wearos"]),
  deviceName: z.string().trim().max(60).optional(),
});

export const POST = route(async (request) => {
  await rateLimit(`pair-start:${clientIp(request)}`, 20, 600);
  const body = await readJson(request, schema);
  return Response.json(await startPairing(body.platform, body.deviceName ?? ""));
});
