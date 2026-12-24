import "server-only";
import Stripe from "stripe";
import { APP_NAME } from "@/lib/catalog";
import { serverConfig, stripeLive } from "./config";
import { sql } from "./db";
import { HttpError } from "./http";
import type { User } from "./auth";

let client: Stripe | null = null;

export function stripe(): Stripe {
  const key = serverConfig.stripeSecretKey();
  if (!key) throw new HttpError(503, "Payments aren't configured yet.");
  client ??= new Stripe(key, { appInfo: { name: APP_NAME } });
  return client;
}

/**
 * Every Stripe object this app creates carries these tags, so FollowThru customers and
 * payments can be filtered apart from Advizion's other products in the same account.
 */
function tags(extra: Record<string, string> = {}): Record<string, string> {
  return { app: "followthru", category: serverConfig.stripeCategory(), ...extra };
}

export async function ensureCustomer(user: User): Promise<string> {
  const live = stripeLive();
  if (user.stripeCustomerId && user.stripeLive === live) return user.stripeCustomerId;
  const customer = await stripe().customers.create(
    { email: user.email, name: user.name || undefined, metadata: tags({ user_id: user.id }) },
    { idempotencyKey: `customer-${user.id}` },
  );
  await sql(
    `update users set stripe_customer_id = $2, stripe_payment_method_id = null, stripe_live = $3
      where id = $1 and (stripe_customer_id is null or stripe_live is distinct from $3)`,
    [user.id, customer.id, live],
  );
  return customer.id;
}

type Payable = { id: string; title: string; stakeCents: number; currency: string; stripePaymentIntentId: string | null; paymentLive: boolean | null };

async function rememberIntent(challengeId: string, intentId: string): Promise<void> {
  await sql("update challenges set stripe_payment_intent_id = $2, payment_live = $3 where id = $1", [challengeId, intentId, stripeLive()]);
}

/** Either the secret the payment form needs, or the payment itself if it has already gone through. */
export async function createStakeIntent(user: User, challenge: Payable): Promise<{ clientSecret: string } | { paid: Stripe.PaymentIntent }> {
  let previous = "first";
  if (challenge.stripePaymentIntentId && challenge.paymentLive === stripeLive()) {
    const existing = await stripe().paymentIntents.retrieve(challenge.stripePaymentIntentId);
    if (existing.status === "succeeded") return { paid: existing };
    if (existing.status === "processing") throw new HttpError(409, "This deposit is still being processed. Give it a minute.");
    const reusable = ["requires_payment_method", "requires_confirmation", "requires_action"].includes(existing.status);
    if (reusable && existing.client_secret && existing.amount === challenge.stakeCents) return { clientSecret: existing.client_secret };
    previous = existing.id;
  }
  const customer = await ensureCustomer(user);
  const intent = await stripe().paymentIntents.create(
    {
      amount: challenge.stakeCents,
      currency: challenge.currency,
      customer,
      setup_future_usage: "off_session",
      // Cards, with Apple Pay and Google Pay on top. Bank debits and pay-later can bounce or can't be refunded in time.
      allowed_payment_method_types: ["card"],
      description: `${APP_NAME} deposit: ${challenge.title}`.slice(0, 200),
      metadata: tags({ challenge_id: challenge.id, user_id: user.id, kind: "stake" }),
    },
    // Opening the payment form twice at once must not make two payments.
    { idempotencyKey: `stake-${challenge.id}-${previous}` },
  );
  if (!intent.client_secret) throw new Error("Stripe did not return a client secret");
  await rememberIntent(challenge.id, intent.id);
  return { clientSecret: intent.client_secret };
}

export async function retrieveIntent(id: string): Promise<Stripe.PaymentIntent> {
  return stripe().paymentIntents.retrieve(id);
}

export async function rememberPaymentMethod(userId: string, intent: Stripe.PaymentIntent): Promise<void> {
  const pm = typeof intent.payment_method === "string" ? intent.payment_method : intent.payment_method?.id;
  if (pm) await sql("update users set stripe_payment_method_id = $2 where id = $1 and stripe_live = $3", [userId, pm, stripeLive()]);
}

export function hasSavedCard(user: User): boolean {
  return user.stripePaymentMethodId !== null && user.stripeLive === stripeLive();
}

/** The saved card is only for starting a goal from the watch. */
export async function forgetCard(user: User): Promise<void> {
  if (hasSavedCard(user) && user.stripePaymentMethodId) await stripe().paymentMethods.detach(user.stripePaymentMethodId);
  await sql("update users set stripe_payment_method_id = null where id = $1", [user.id]);
}

export async function chargeSavedCard(
  user: User,
  challenge: Payable,
): Promise<{ ok: true; intent: Stripe.PaymentIntent } | { ok: false }> {
  if (!hasSavedCard(user) || !user.stripePaymentMethodId) return { ok: false };
  try {
    const customer = await ensureCustomer(user);
    const intent = await stripe().paymentIntents.create(
      {
        amount: challenge.stakeCents,
        currency: challenge.currency,
        customer,
        payment_method: user.stripePaymentMethodId,
        off_session: true,
        confirm: true,
        description: `${APP_NAME} deposit: ${challenge.title}`.slice(0, 200),
        metadata: tags({ challenge_id: challenge.id, user_id: user.id, kind: "stake", source: "watch" }),
      },
      { idempotencyKey: `stake-offsession-${challenge.id}` },
    );
    await rememberIntent(challenge.id, intent.id);
    return intent.status === "succeeded" ? { ok: true, intent } : { ok: false };
  } catch (error) {
    console.error(`[stripe] saved card charge failed: ${error instanceof Error ? error.message : "unknown"}`);
    return { ok: false };
  }
}

/**
 * Sends back what is left of a deposit. Stripe repeats its answer to the same key for a day, failures
 * too, so the key changes every hour and an earlier refund is looked up first: never two of them.
 */
export async function refundStake(
  challenge: { id: string; userId: string; stripePaymentIntentId: string },
  amountCents: number,
): Promise<string> {
  const { data } = await stripe().refunds.list({ payment_intent: challenge.stripePaymentIntentId, limit: 100 });
  const earlier = data.find((r) => r.metadata?.kind === "refund" && r.status !== "failed" && r.status !== "canceled");
  if (earlier) return earlier.id;
  const refund = await stripe().refunds.create(
    {
      payment_intent: challenge.stripePaymentIntentId,
      amount: amountCents,
      metadata: tags({ challenge_id: challenge.id, user_id: challenge.userId, kind: "refund" }),
    },
    { idempotencyKey: `refund-${challenge.id}-${new Date().toISOString().slice(0, 13)}` },
  );
  return refund.id;
}

/** All of a payment that no goal was waiting for. */
export async function returnPayment(intent: Stripe.PaymentIntent): Promise<void> {
  await stripe().refunds.create(
    { payment_intent: intent.id, metadata: tags({ challenge_id: intent.metadata?.challenge_id ?? "", kind: "returned" }) },
    { idempotencyKey: `return-${intent.id}` },
  );
}

export function constructWebhookEvent(rawBody: string, signature: string | null): Stripe.Event {
  const secret = serverConfig.stripeWebhookSecret();
  if (!secret) throw new HttpError(503, "Stripe webhooks aren't configured.");
  if (!signature) throw new HttpError(400, "Missing Stripe signature.");
  try {
    return stripe().webhooks.constructEvent(rawBody, signature, secret);
  } catch {
    throw new HttpError(400, "Invalid Stripe signature.");
  }
}
