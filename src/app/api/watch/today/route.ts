import { requireAuth } from "@/lib/server/auth";
import { buildView, loadLiveBundles } from "@/lib/server/challenges";
import { route } from "@/lib/server/http";
import { watchToday } from "@/lib/server/watch";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  const now = new Date();
  const bundles = await loadLiveBundles(user.id, now);
  return Response.json(watchToday(user, bundles.map((b) => buildView(b, now)), now));
});
