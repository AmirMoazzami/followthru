import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { talk, talkSchema } from "@/lib/server/talk";
import { watchDay } from "@/lib/server/watch-day";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  const { reply, changes } = await talk(user, await readJson(request, talkSchema));
  return Response.json(await watchDay(user, [reply, ...changes].filter(Boolean).join("\n")));
});
