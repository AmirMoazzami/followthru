import { requireAuth } from "@/lib/server/auth";
import { act, actSchema, checkIns } from "@/lib/server/check-ins";
import { readJson, route } from "@/lib/server/http";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  const message = await act(user, await readJson(request, actSchema));
  return Response.json({ message, checkIns: await checkIns(user) });
});
