import { z } from "zod";
import { deleteAccount, deleteAccountSchema } from "@/lib/server/account";
import { aiChoiceSchema, chooseAi } from "@/lib/server/ai-choice";
import { clearSessionCookie, requireAuth, safeTimezone, userView } from "@/lib/server/auth";
import { userStats } from "@/lib/server/challenges";
import { sql } from "@/lib/server/db";
import { readJson, route } from "@/lib/server/http";
import { themeOf } from "@/lib/server/profile";
import { forgetCard } from "@/lib/server/stripe";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  const [stats, theme] = await Promise.all([userStats(user.id), themeOf(user.id)]);
  return Response.json({ user: userView(user), stats, theme });
});

const patchSchema = z.object({ timezone: z.string().max(64), aiChoice: aiChoiceSchema, forgetCard: z.literal(true) }).partial();

export const PATCH = route(async (request) => {
  const { user } = await requireAuth(request);
  const body = await readJson(request, patchSchema);
  const next = { ...user };
  if (body.aiChoice !== undefined) {
    await chooseAi(user.id, body.aiChoice);
    next.aiChoice = body.aiChoice;
  }
  if (body.forgetCard) {
    await forgetCard(user);
    next.stripePaymentMethodId = null;
  }
  if (body.timezone !== undefined) {
    next.timezone = safeTimezone(body.timezone);
    await sql("update users set timezone = $2 where id = $1", [user.id, next.timezone]);
  }
  return Response.json({ user: userView(next) });
});

export const DELETE = route(async (request) => {
  const { user } = await requireAuth(request);
  await deleteAccount(user, await readJson(request, deleteAccountSchema));
  return Response.json({ ok: true }, { headers: { "set-cookie": clearSessionCookie(request) } });
});
