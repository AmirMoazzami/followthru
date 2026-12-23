import { requireAuth } from "@/lib/server/auth";
import { logSlip, slipSchema } from "@/lib/server/focus";
import { readJson, route } from "@/lib/server/http";

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json(await logSlip(user, await readJson(request, slipSchema)), { status: 201 });
});
