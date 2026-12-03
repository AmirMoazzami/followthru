import { adminSummary } from "@/lib/server/admin";
import { requireAuth, userView } from "@/lib/server/auth";
import { HttpError, route } from "@/lib/server/http";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  if (!userView(user).isAdmin) throw new HttpError(403, "Admins only.");
  return Response.json(await adminSummary());
});
