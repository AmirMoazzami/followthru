import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";
import { confirmPairing } from "@/lib/server/watch";

const schema = z.object({
  code: z
    .string()
    .transform((v) => v.replace(/\D/g, ""))
    .pipe(z.string().length(6, "Enter the 6-digit code from your watch")),
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  await rateLimit(`pair-confirm:${user.id}`, 10, 600, "Too many attempts. Wait a few minutes and try again.");
  const body = await readJson(request, schema);
  return Response.json({ ok: true, ...(await confirmPairing(user.id, body.code)) });
});
