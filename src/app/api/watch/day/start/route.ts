import { requireAuth } from "@/lib/server/auth";
import { route } from "@/lib/server/http";
import { startDay } from "@/lib/server/todos";
import { watchDay } from "@/lib/server/watch-day";
import { plural } from "@/lib/format";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  const { today, carried } = await startDay(user);
  const message =
    today.length === 0
      ? "Your day is on. Nothing is planned yet."
      : `${plural(today.length, "thing")} today${carried > 0 ? `, ${carried} carried over` : ""}. First: ${today[0].title}.`;
  return Response.json(await watchDay(user, message));
});
