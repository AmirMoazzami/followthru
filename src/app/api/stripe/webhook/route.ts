import { depositFailed, disputeChanged, refundFailed, settleDeposit } from "@/lib/server/deposits";
import { route } from "@/lib/server/http";
import { constructWebhookEvent } from "@/lib/server/stripe";

/** Keep in step with the events in infra/stripe-keys.sh. */
export const POST = route(async (request) => {
  const event = constructWebhookEvent(await request.text(), request.headers.get("stripe-signature"));
  switch (event.type) {
    case "payment_intent.succeeded":
      await settleDeposit(event.data.object);
      break;
    case "payment_intent.payment_failed":
      await depositFailed(event.data.object);
      break;
    case "refund.failed":
      await refundFailed(event.data.object);
      break;
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed":
      await disputeChanged(event.data.object);
      break;
  }
  return Response.json({ received: true });
});
