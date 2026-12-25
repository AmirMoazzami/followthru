import { addAffirmation, affirmationInput, dateParam, listAffirmations } from "@/lib/server/affirmations";
import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  const date = dateParam.parse(new URL(request.url).searchParams.get("date"));
  return Response.json({ affirmations: await listAffirmations(user.id, date) });
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json({ id: await addAffirmation(user.id, await readJson(request, affirmationInput)) }, { status: 201 });
});
