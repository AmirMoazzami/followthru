import { requireAuth } from "@/lib/server/auth";
import { checkIns } from "@/lib/server/check-ins";
import { route } from "@/lib/server/http";
import { catchUp } from "@/lib/server/todos";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json({ checkIns: await checkIns(user) });
});

/** A phone that just woke up for a check-in: anything missed is fitted in again first, then it gets the fresh list. */
export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  await catchUp(user);
  return Response.json({ checkIns: await checkIns(user) });
});
