import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { buildView, loadOwnedBundle, quitChallenge } from "@/lib/server/challenges";
import { HttpError, readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";

type Context = { params: Promise<{ id: string }> };

const schema = z.object({ confirm: z.string().max(20).optional() });

export const POST = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  const id = idParam.parse((await params).id);
  const body = await readJson(request, schema);
  const current = await loadOwnedBundle(user.id, id);
  if (current.challenge.status === "active" && !current.challenge.rigid && body.confirm?.trim().toUpperCase() !== "QUIT") {
    throw new HttpError(400, 'Type QUIT to confirm.');
  }
  const outcome = await quitChallenge(user.id, id);
  const bundle = await loadOwnedBundle(user.id, id);
  return Response.json({ outcome, challenge: buildView(bundle) });
});
