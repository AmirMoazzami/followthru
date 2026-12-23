import { z } from "zod";
import { deleteAccount, deleteAccountSchema } from "@/lib/server/account";
import { clearSessionCookie, requireAuth, safeTimezone, userView } from "@/lib/server/auth";
import { userStats } from "@/lib/server/challenges";
import { sql } from "@/lib/server/db";
import { readJson, route } from "@/lib/server/http";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json({ user: userView(user), stats: await userStats(user.id) });
});

const patchSchema = z.object({ timezone: z.string().max(64) });

export const PATCH = route(async (request) => {
  const { user } = await requireAuth(request);
  const body = await readJson(request, patchSchema);
  const timezone = safeTimezone(body.timezone);
  await sql("update users set timezone = $2 where id = $1", [user.id, timezone]);
  return Response.json({ user: userView({ ...user, timezone }) });
});

export const DELETE = route(async (request) => {
  const { user } = await requireAuth(request);
  await deleteAccount(user, await readJson(request, deleteAccountSchema));
  return Response.json({ ok: true }, { headers: { "set-cookie": clearSessionCookie(request) } });
});
