import { requireAuth } from "@/lib/server/auth";
import { activateChallenge, buildView, loadOwnedBundle } from "@/lib/server/challenges";
import { serverConfig } from "@/lib/server/config";
import { settleDeposit } from "@/lib/server/deposits";
import { HttpError, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";
import { createStakeIntent } from "@/lib/server/stripe";

type Context = { params: Promise<{ id: string }> };

export const POST = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  const id = idParam.parse((await params).id);
  const bundle = await loadOwnedBundle(user.id, id);
  const c = bundle.challenge;
  if (c.status !== "pending_payment") throw new HttpError(409, "This goal is already paid.");

  if (c.paymentMode === "demo") {
    await activateChallenge(c.id, { status: "demo" });
    return Response.json({ status: "active", challenge: buildView(await loadOwnedBundle(user.id, id)) });
  }

  const publishableKey = serverConfig.stripePublishableKey();
  if (!publishableKey) throw new HttpError(503, "Payments are missing their publishable key.");
  const intent = await createStakeIntent(user, c);
  if ("paid" in intent) {
    await settleDeposit(intent.paid);
    return Response.json({ status: "active", challenge: buildView(await loadOwnedBundle(user.id, id)) });
  }
  return Response.json({ status: "requires_payment", clientSecret: intent.clientSecret, publishableKey });
});
