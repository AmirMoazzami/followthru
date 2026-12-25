import { requireAuth } from "@/lib/server/auth";
import { LONG_BODY, readJson, route } from "@/lib/server/http";
import { talk, talkSchema } from "@/lib/server/talk";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json(await talk(user, await readJson(request, talkSchema, LONG_BODY)));
});
