import { z } from "zod";
import { assertSameSite, createSession, safeTimezone, sessionCookie, upsertUser, userView } from "@/lib/server/auth";
import { confirmSignUp, forgotPassword, resendCode, resetPassword, signIn, signUp } from "@/lib/server/cognito";
import { sql } from "@/lib/server/db";
import { clientIp, readJson, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";

const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address."));
const password = z.string().min(1, "Enter your password.").max(256);
const newPassword = z.string().min(10, "Use at least 10 characters.").max(256);
const code = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code from the email.");
const timezone = z.string().max(64).optional();

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sign-up"), email, password: newPassword, name: z.string().trim().min(1, "Enter your name.").max(80) }),
  z.object({ action: z.literal("confirm"), email, code, password, timezone }),
  z.object({ action: z.literal("resend"), email }),
  z.object({ action: z.literal("sign-in"), email, password, timezone }),
  z.object({ action: z.literal("forgot"), email }),
  z.object({ action: z.literal("reset"), email, code, password: newPassword, timezone }),
]);

/** Email and password accounts. `status` tells the screen what to show next. */
export const POST = route(async (request) => {
  assertSameSite(request);
  const body = await readJson(request, schema);
  await rateLimit(`email:${clientIp(request)}`, 60, 600);

  if (body.action === "sign-up" || body.action === "resend" || body.action === "forgot") {
    // Each of these can send an email, so a stranger's inbox can't be flooded from here.
    await rateLimit(`email-send:${body.email}`, 5, 3600, "We've sent several emails already. Try again in an hour.");
    if (body.action === "sign-up") await signUp(body);
    if (body.action === "resend") await resendCode(body.email);
    if (body.action === "forgot") await forgotPassword(body.email);
    return Response.json({ status: body.action === "forgot" ? "reset" : "confirm" });
  }

  await rateLimit(`email-try:${body.email}`, 15, 900, "Too many tries. Wait 15 minutes and try again.");
  if (body.action === "confirm") await confirmSignUp(body.email, body.code);
  if (body.action === "reset") await resetPassword(body.email, body.code, body.password);

  const profile = await signIn(body.email, body.password);
  if (!profile) return Response.json({ status: "confirm" });
  const user = await upsertUser("email", profile, safeTimezone(body.timezone));
  // Whoever knew the old password is signed out everywhere, watches included.
  if (body.action === "reset") await sql("delete from sessions where user_id = $1", [user.id]);
  const session = await createSession(user.id, "app");
  return Response.json(
    { status: "signed-in", user: userView(user) },
    { headers: { "set-cookie": sessionCookie(request, session.token, session.maxAgeSeconds) } },
  );
});
