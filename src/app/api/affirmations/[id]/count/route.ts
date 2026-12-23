import { countAffirmation, countInput } from "@/lib/server/affirmations";
import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";

export const POST = route(async (request, { params }: { params: Promise<{ id: string }> }) => {
  const { user } = await requireAuth(request);
  await countAffirmation(user.id, idParam.parse((await params).id), await readJson(request, countInput));
  return Response.json({ ok: true });
});
