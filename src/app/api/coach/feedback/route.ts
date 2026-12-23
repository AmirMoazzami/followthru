import { requireAuth } from "@/lib/server/auth";
import { giveFeedback } from "@/lib/server/coach-chat";
import { route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  await rateLimit(`feedback:${user.id}`, 20, 86_400, "You've asked for a lot of feedback today. Go do the work and ask again tomorrow.");
  return Response.json({ message: await giveFeedback(user) });
});
