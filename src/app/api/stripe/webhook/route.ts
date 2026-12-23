import type Stripe from "stripe";
import { formatMoney } from "@/lib/format";
import { activateChallenge, loadBundle } from "@/lib/server/challenges";
import { route } from "@/lib/server/http";
import { notify } from "@/lib/server/notify";
import { constructWebhookEvent, rememberPaymentMethod } from "@/lib/server/stripe";

function stakeChallengeId(intent: Stripe.PaymentIntent): string | null {
  const meta = intent.metadata ?? {};
  return meta.app === "followthru" && meta.kind === "stake" && meta.challenge_id ? meta.challenge_id : null;
}

export const POST = route(async (request) => {
  const event = constructWebhookEvent(await request.text(), request.headers.get("stripe-signature"));

  if (event.type === "payment_intent.succeeded") {
    const intent = event.data.object;
    const challengeId = stakeChallengeId(intent);
    const bundle = challengeId ? await loadBundle(challengeId) : null;
    if (bundle && bundle.challenge.status === "pending_payment" && intent.amount === bundle.challenge.stakeCents) {
      await rememberPaymentMethod(bundle.challenge.userId, intent);
      await activateChallenge(bundle.challenge.id, { status: "paid", intentId: intent.id });
    }
  }

  if (event.type === "payment_intent.payment_failed") {
    const intent = event.data.object;
    const challengeId = stakeChallengeId(intent);
    const bundle = challengeId ? await loadBundle(challengeId) : null;
    if (bundle && bundle.challenge.status === "pending_payment") {
      await notify({
        userId: bundle.challenge.userId,
        challengeId: bundle.challenge.id,
        kind: "payment_failed",
        title: "Your deposit didn't go through",
        body: `We couldn't charge ${formatMoney(bundle.challenge.stakeCents)}. Open the goal and try another card.`,
      });
    }
  }

  return Response.json({ received: true });
});
