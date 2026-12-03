import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { buildView, loadLiveBundles } from "@/lib/server/challenges";
import { handleCoachMessage } from "@/lib/server/coach-chat";
import { readJson, route } from "@/lib/server/http";
import { watchToday } from "@/lib/server/watch";

const schema = z.object({
  message: z.string().trim().min(1, "Say something to your coach").max(500),
  checkin: z.boolean().default(false),
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  const body = await readJson(request, schema);
  const { reply } = await handleCoachMessage(user, body.message, body.checkin);
  const now = new Date();
  const bundles = await loadLiveBundles(user.id, now);
  return Response.json({ reply: reply.content, today: watchToday(user, bundles.map((b) => buildView(b, now)), now) });
});
