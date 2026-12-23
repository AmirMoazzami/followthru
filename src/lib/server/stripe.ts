import "server-only";
import Stripe from "stripe";
import { APP_NAME } from "@/lib/catalog";
import { serverConfig } from "./config";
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
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await stripe().customers.create(
    { email: user.email, name: user.name || undefined, metadata: tags({ user_id: user.id }) },
    { idempotencyKey: `customer-${user.id}` },
  );
  await sql("update users set stripe_customer_id = $2 where id = $1 and stripe_customer_id is null", [
    user.id,
    customer.id,
  ]);
  return customer.id;
}

export async function createStakeIntent(
  user: User,
  challenge: { id: string; title: string; stakeCents: number; currency: string; stripePaymentIntentId: string | null },
): Promise<{ id: string; clientSecret: string }> {
  if (challenge.stripePaymentIntentId) {
    const existing = await stripe().paymentIntents.retrieve(challenge.stripePaymentIntentId);
    const reusable = ["requires_payment_method", "requires_confirmation", "requires_action"].includes(existing.status);
    if (reusable && existing.client_secret && existing.amount === challenge.stakeCents) {
      return { id: existing.id, clientSecret: existing.client_secret };
    }
    if (existing.status === "succeeded" || existing.status === "processing") {
      throw new HttpError(409, "This deposit is already paid.");
    }
  }
  const customer = await ensureCustomer(user);
  const intent = await stripe().paymentIntents.create({
    amount: challenge.stakeCents,
    currency: challenge.currency,
    customer,
    setup_future_usage: "off_session",
    automatic_payment_methods: { enabled: true },
    description: `${APP_NAME} deposit: ${challenge.title}`.slice(0, 200),
    metadata: tags({ challenge_id: challenge.id, user_id: user.id, kind: "stake" }),
  });
  if (!intent.client_secret) throw new Error("Stripe did not return a client secret");
  await sql("update challenges set stripe_payment_intent_id = $2 where id = $1", [challenge.id, intent.id]);
  return { id: intent.id, clientSecret: intent.client_secret };
}

export async function retrieveIntent(id: string): Promise<Stripe.PaymentIntent> {
  return stripe().paymentIntents.retrieve(id);
}

export async function rememberPaymentMethod(userId: string, intent: Stripe.PaymentIntent): Promise<void> {
  const pm = typeof intent.payment_method === "string" ? intent.payment_method : intent.payment_method?.id;
  if (pm) await sql("update users set stripe_payment_method_id = $2 where id = $1", [userId, pm]);
}

export async function chargeSavedCard(
  user: User,
  challenge: { id: string; title: string; stakeCents: number; currency: string },
): Promise<{ ok: true; intent: Stripe.PaymentIntent } | { ok: false }> {
  if (!user.stripePaymentMethodId) return { ok: false };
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
    await sql("update challenges set stripe_payment_intent_id = $2 where id = $1", [challenge.id, intent.id]);
    return intent.status === "succeeded" ? { ok: true, intent } : { ok: false };
  } catch (error) {
    console.error(`[stripe] saved card charge failed: ${error instanceof Error ? error.message : "unknown"}`);
    return { ok: false };
  }
}

export async function refundStake(
  challenge: { id: string; userId: string; stripePaymentIntentId: string },
  amountCents: number,
): Promise<string> {
  const refund = await stripe().refunds.create(
    {
      payment_intent: challenge.stripePaymentIntentId,
      amount: amountCents,
      metadata: tags({ challenge_id: challenge.id, user_id: challenge.userId, kind: "refund" }),
    },
    { idempotencyKey: `refund-${challenge.id}` },
  );
  return refund.id;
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
