import { z } from "zod";
import {
  assertSameSite,
  createDemoUser,
  createSession,
  safeTimezone,
  sessionCookie,
  userView,
} from "@/lib/server/auth";
import { serverConfig } from "@/lib/server/config";
import { HttpError, clientIp, readJson, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";

const schema = z.object({ timezone: z.string().max(64).optional() });

export const POST = route(async (request) => {
  assertSameSite(request);
  if (!serverConfig.demoLoginEnabled()) throw new HttpError(403, "The demo is turned off. Sign in with Google.");
  await rateLimit(`demo:${clientIp(request)}`, 10, 3600, "Too many demo accounts from this network. Try again later.");
  const body = await readJson(request, schema);
  const user = await createDemoUser(safeTimezone(body.timezone));
  const session = await createSession(user.id, "app");
  return Response.json(
    { user: userView(user) },
    { headers: { "set-cookie": sessionCookie(request, session.token, session.maxAgeSeconds) } },
  );
});
