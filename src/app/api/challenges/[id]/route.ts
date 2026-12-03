import { requireAuth } from "@/lib/server/auth";
import { buildView, ledgerFor, loadOwnedBundle, syncBundle } from "@/lib/server/challenges";
import { route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";

type Context = { params: Promise<{ id: string }> };

export const GET = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  const id = idParam.parse((await params).id);
  const now = new Date();
  let bundle = await loadOwnedBundle(user.id, id);
  if ((await syncBundle(bundle, now)).changed) bundle = await loadOwnedBundle(user.id, id);
  return Response.json({ challenge: buildView(bundle, now), ledger: await ledgerFor(id) });
});
