import "server-only";
import type Stripe from "stripe";
import { formatMoney } from "@/lib/format";
import { activateChallenge, loadBundle } from "./challenges";
import { sql } from "./db";
import { notify, type NewNotification } from "./notify";
import { rememberPaymentMethod, retrieveIntent, returnPayment } from "./stripe";

/** The goal a payment is for. Null for everything else in the same Stripe account. */
async function goalFor(intent: Stripe.PaymentIntent) {
  const meta = intent.metadata ?? {};
  const id = meta.app === "followthru" && meta.kind === "stake" ? meta.challenge_id : null;
  const goal = id ? (await loadBundle(id))?.challenge : null;
  return goal?.paymentMode === "stripe" ? goal : null;
}

/** Stripe can tell us the same thing twice. People should hear it once. */
async function notifyOnce(note: NewNotification): Promise<void> {
  const seen = await sql("select 1 from notifications where challenge_id = $1 and kind = $2 limit 1", [note.challengeId, note.kind]);
  if (seen.length === 0) await notify(note);
}

/**
 * A deposit went through. Starts its goal, or sends the money straight back if that goal was
 * discarded or is already paid. Safe to call more than once for the same payment.
 */
export async function settleDeposit(intent: Stripe.PaymentIntent): Promise<"started" | "already" | "returned" | "not_ours"> {
  const goal = await goalFor(intent);
  if (!goal) return "not_ours";
  if (goal.status === "pending_payment" && intent.amount === goal.stakeCents) {
    await rememberPaymentMethod(goal.userId, intent);
    if (await activateChallenge(goal.id, { status: "paid", intentId: intent.id })) return "started";
  }
  const now = (await loadBundle(goal.id))!.challenge;
  if (now.stripePaymentIntentId === intent.id && now.paymentStatus !== "unpaid") return "already";
  await returnPayment(intent);
  await notifyOnce({
    userId: goal.userId,
    challengeId: goal.id,
    kind: "deposit_returned",
    title: `${formatMoney(intent.amount)} is on its way back`,
    body: `"${goal.title}" wasn't waiting for a deposit any more, so we refunded all of it to your card.`,
  });
  return "returned";
}

export async function depositFailed(intent: Stripe.PaymentIntent): Promise<void> {
  const goal = await goalFor(intent);
  if (goal?.status !== "pending_payment") return;
  await notify({
    userId: goal.userId,
    challengeId: goal.id,
    kind: "payment_failed",
    title: "Your deposit didn't go through",
    body: `We couldn't charge ${formatMoney(goal.stakeCents)}. Open the goal and try another card.`,
  });
}

/** The money came back to us, for example because the card's account is closed. Someone has to pay it another way. */
export async function refundFailed(refund: Stripe.Refund): Promise<void> {
  const id = refund.metadata?.app === "followthru" && refund.metadata.kind === "refund" ? refund.metadata.challenge_id : null;
  if (!id) return;
  const [goal] = await sql<{ user_id: string }>(
    `update challenges set payment_status = 'refund_failed'
      where id = $1 and payment_status in ('refunded', 'partially_refunded', 'refund_pending') returning user_id`,
    [id],
  );
  if (!goal) return;
  console.error(`[refund] ${id} was refused by the bank and has to be paid another way`);
  await notifyOnce({
    userId: goal.user_id,
    challengeId: id,
    kind: "refund_failed",
    title: "Your refund couldn't reach your card",
    body: `Your bank turned down ${formatMoney(refund.amount)}. We still have it, and we'll arrange another way to pay you.`,
  });
}

/** Someone asked their bank to take a deposit back. The bank decides, and we don't refund the same money twice. */
export async function disputeChanged(dispute: Stripe.Dispute): Promise<void> {
  const intentId = typeof dispute.payment_intent === "string" ? dispute.payment_intent : dispute.payment_intent?.id;
  if (!intentId) return;
  // Closed "warnings" were only a question from the bank: the money never left.
  const status = dispute.status === "won" || dispute.status === "warning_closed" ? "won" : dispute.status === "lost" ? "lost" : "open";
  const rows = await sql<{ id: string }>("update challenges set dispute_status = $2 where stripe_payment_intent_id = $1 returning id", [intentId, status]);
  for (const { id } of rows) console.error(`[dispute] ${id} is ${status}`);
}

/** Called before an unpaid goal is thrown away, in case it was paid and Stripe's message never arrived. */
export async function settleBeforeDiscarding(intentId: string): Promise<void> {
  const intent = await retrieveIntent(intentId);
  if (intent.status === "succeeded") await settleDeposit(intent);
}
