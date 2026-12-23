import { requireAuth } from "@/lib/server/auth";
import { activateChallenge, buildView, loadOwnedBundle } from "@/lib/server/challenges";
import { HttpError, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";
import { rememberPaymentMethod, retrieveIntent } from "@/lib/server/stripe";

type Context = { params: Promise<{ id: string }> };

export const POST = route(async (request, { params }: Context) => {
  const { user } = await requireAuth(request);
  const id = idParam.parse((await params).id);
  const bundle = await loadOwnedBundle(user.id, id);
  const c = bundle.challenge;
  if (c.status === "active") return Response.json({ status: "active", challenge: buildView(bundle) });
  if (c.status !== "pending_payment" || c.paymentMode !== "stripe" || !c.stripePaymentIntentId) {
    throw new HttpError(409, "There's no payment to confirm for this goal.");
  }
  const intent = await retrieveIntent(c.stripePaymentIntentId);
  if (intent.metadata?.challenge_id !== c.id || intent.amount !== c.stakeCents) {
    throw new HttpError(409, "This payment doesn't match the goal.");
  }
  if (intent.status !== "succeeded") return Response.json({ status: intent.status });
  await rememberPaymentMethod(user.id, intent);
  await activateChallenge(c.id, { status: "paid", intentId: intent.id });
  return Response.json({ status: "active", challenge: buildView(await loadOwnedBundle(user.id, id)) });
});
