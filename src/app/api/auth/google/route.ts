import { z } from "zod";
import {
  assertSameSite,
  createSession,
  safeTimezone,
  sessionCookie,
  upsertGoogleUser,
  userView,
} from "@/lib/server/auth";
import { verifyGoogleIdToken } from "@/lib/server/google";
import { clientIp, readJson, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";

const schema = z.object({
  credential: z.string().min(20).max(4096),
  timezone: z.string().max(64).optional(),
});

export const POST = route(async (request) => {
  assertSameSite(request);
  await rateLimit(`google:${clientIp(request)}`, 30, 600);
  const body = await readJson(request, schema);
  const profile = await verifyGoogleIdToken(body.credential);
  const user = await upsertGoogleUser(profile, safeTimezone(body.timezone));
  const session = await createSession(user.id, "app");
  return Response.json(
    { user: userView(user) },
    { headers: { "set-cookie": sessionCookie(request, session.token, session.maxAgeSeconds) } },
  );
});
