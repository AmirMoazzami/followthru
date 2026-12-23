import { requireAuth } from "@/lib/server/auth";
import { lookAfter } from "@/lib/server/day";
import { route } from "@/lib/server/http";

/** The open app calls this every minute, so the day stays on track between server timer runs. */
export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json(await lookAfter(user));
});
