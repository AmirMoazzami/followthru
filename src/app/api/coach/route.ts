import { z } from "zod";
import { LONG_TEXT } from "@/lib/catalog";
import { coachFor } from "@/lib/server/ai-choice";
import { requireAuth } from "@/lib/server/auth";
import { coachHistory, handleCoachMessage } from "@/lib/server/coach-chat";
import { LONG_BODY, readJson, route } from "@/lib/server/http";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  const [messages, provider] = await Promise.all([coachHistory(user.id), coachFor(user.id)]);
  return Response.json({ messages, provider });
});

const schema = z.object({
  message: z.string().trim().min(1, "Say something to your coach").max(LONG_TEXT, "That's too long for one message. Split it in two."),
  checkin: z.boolean().default(false),
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  const body = await readJson(request, schema, LONG_BODY);
  return Response.json(await handleCoachMessage(user, body.message, body.checkin));
});
