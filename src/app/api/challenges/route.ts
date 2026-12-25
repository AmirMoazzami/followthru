import { requireAuth, safeTimezone } from "@/lib/server/auth";
import { buildView, createChallenge, loadLiveBundles, loadUserBundles } from "@/lib/server/challenges";
import { sql } from "@/lib/server/db";
import { readJson, route } from "@/lib/server/http";
import { assertLifelines } from "@/lib/server/profile";
import { rateLimit } from "@/lib/server/rate-limit";
import { createChallengeSchema } from "@/lib/server/schemas";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  const now = new Date();
  const live = await loadLiveBundles(user.id, now);
  const ended = await loadUserBundles(user.id, ["completed", "failed", "quit"]);
  return Response.json({
    live: live.map((b) => buildView(b, now)),
    history: ended.slice(0, 20).map((b) => buildView(b, now)),
  });
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  await rateLimit(`create:${user.id}`, 20, 3600);
  const body = await readJson(request, createChallengeSchema);
  await assertLifelines(user.id, body);
  const timezone = safeTimezone(body.timezone ?? user.timezone);
  if (timezone !== user.timezone) {
    await sql("update users set timezone = $2 where id = $1", [user.id, timezone]);
  }
  const bundle = await createChallenge(user, { ...body, timezone, source: "phone" });
  return Response.json({ challenge: buildView(bundle) }, { status: 201 });
});
