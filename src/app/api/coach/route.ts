import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { coachHistory, handleCoachMessage } from "@/lib/server/coach-chat";
import { coachProvider } from "@/lib/server/config";
import { readJson, route } from "@/lib/server/http";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json({ messages: await coachHistory(user.id), provider: coachProvider() });
});

const schema = z.object({
  message: z.string().trim().min(1, "Say something to your coach").max(1000),
  checkin: z.boolean().default(false),
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  const body = await readJson(request, schema);
  return Response.json(await handleCoachMessage(user, body.message, body.checkin));
});
