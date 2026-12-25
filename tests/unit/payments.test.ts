import { beforeEach, describe, expect, it, vi } from "vitest";

/** Stands in for Stripe's servers. Signatures are checked by the real library. */
const fake = vi.hoisted(() => ({
  intents: new Map<string, Record<string, unknown>>(),
  refunds: [] as Record<string, unknown>[],
  byKey: new Map<string, unknown>(),
  detached: [] as string[],
  refundError: null as Error | null,
}));

vi.mock("stripe", async (original) => {
  const { default: Real } = await original<typeof import("stripe")>();
  const webhooks = new Real("sk_test_unit").webhooks;
  const once = <T>(key: string | undefined, make: () => T): T => {
    if (key && fake.byKey.has(key)) return fake.byKey.get(key) as T;
    const made = make();
    if (key) fake.byKey.set(key, made);
    return made;
  };
  type Options = { idempotencyKey?: string };
  class FakeStripe {
    webhooks = webhooks;
    customers = {
      create: async (_: unknown, o: Options) => once(o.idempotencyKey, () => ({ id: `cus_${fake.byKey.size}` })),
      del: async () => ({}),
    };
    paymentMethods = { detach: async (id: string) => void fake.detached.push(id) };
    paymentIntents = {
      create: async (params: Record<string, unknown>, o: Options) =>
        once(o.idempotencyKey, () => {
          const id = `pi_${Math.random().toString(36).slice(2)}`;
          const intent = { id, client_secret: `${id}_secret`, status: params.confirm ? "succeeded" : "requires_payment_method", ...params };
          fake.intents.set(id, intent);
          return intent;
        }),
      retrieve: async (id: string) => fake.intents.get(id),
    };
    refunds = {
      list: async ({ payment_intent }: { payment_intent: string }) => ({ data: fake.refunds.filter((r) => r.payment_intent === payment_intent) }),
      create: async (params: Record<string, unknown>, o: Options) => {
        if (fake.refundError) throw fake.refundError;
        return once(o.idempotencyKey, () => {
          const intent = fake.intents.get(String(params.payment_intent))!;
          const refund = { id: `re_${fake.refunds.length + 1}`, status: "succeeded", amount: intent.amount, ...params };
          fake.refunds.push(refund);
          return refund;
        });
      },
    };
  }
  return { default: FakeStripe };
});

import RealStripe from "stripe";
import { POST as webhook } from "@/app/api/stripe/webhook/route";
import { adminSummary } from "@/lib/server/admin";
import { createDemoUser, type User } from "@/lib/server/auth";
import { coachCheckIn, checkInTask, createChallenge, loadBundle, quitChallenge, type CreateChallengeInput } from "@/lib/server/challenges";
import { sql } from "@/lib/server/db";
import { createStakeIntent, forgetCard, hasSavedCard, stripe } from "@/lib/server/stripe";
import { runTick } from "@/lib/server/tick";

const SECRET = "whsec_unit_test";
const input: CreateChallengeInput = {
  title: "Run every morning",
  why: "",
  category: "fitness",
  tasks: [{ title: "Run 3 km", dueMinutes: 23 * 60 + 50, daysMask: 127, remindMinutes: 30 }],
  coachCheckIn: true,
  coachDueMinutes: 23 * 60 + 55,
  days: 1,
  startOption: "today",
  stakeCents: 5000,
  latePenaltyPct: 10,
  lifelines: 0,
  charityId: "american-cancer-society",
  timezone: "UTC",
  source: "phone",
};

const goal = async (id: string) => (await loadBundle(id))!.challenge;
const reload = async (user: User): Promise<User> => {
  const [row] = await sql<Record<string, string | boolean | null>>("select * from users where id = $1", [user.id]);
  return { ...user, stripeCustomerId: row.stripe_customer_id as string, stripePaymentMethodId: row.stripe_payment_method_id as string, stripeLive: row.stripe_live as boolean };
};
const notes = async (id: string) => (await sql<{ kind: string }>("select kind from notifications where challenge_id = $1", [id])).map((n) => n.kind);

async function send(type: string, object: unknown, secret = SECRET) {
  const payload = JSON.stringify({ id: "evt_1", object: "event", type, data: { object } });
  const signature = stripe().webhooks.generateTestHeaderString({ payload, secret });
  return webhook(new Request("http://localhost/api/stripe/webhook", { method: "POST", body: payload, headers: { "stripe-signature": signature } }), undefined as never);
}

/** A real account with a goal waiting for its deposit, and the payment form open. */
async function waiting(overrides: Partial<CreateChallengeInput> = {}) {
  const demo = await createDemoUser("UTC");
  await sql("update users set provider = 'email' where id = $1", [demo.id]);
  const user: User = { ...demo, provider: "email" };
  const { challenge } = await createChallenge(user, { ...input, ...overrides });
  expect(challenge.paymentMode).toBe("stripe");
  await createStakeIntent(user, challenge);
  const intent = fake.intents.get((await goal(challenge.id)).stripePaymentIntentId!)!;
  return { user: await reload(user), id: challenge.id, intent };
}
async function paid(overrides: Partial<CreateChallengeInput> = {}) {
  const w = await waiting(overrides);
  Object.assign(w.intent, { status: "succeeded", payment_method: "pm_card" });
  expect((await send("payment_intent.succeeded", w.intent)).status).toBe(200);
  return { ...w, user: await reload(w.user) };
}
/** Ends a one-day goal with everything done. */
async function finish(user: User, id: string) {
  const task = (await loadBundle(id))!.tasks.find((t) => t.kind === "task")!;
  await checkInTask(user.id, id, task.id);
  await coachCheckIn(user.id);
  await runTick(new Date(Date.now() + 2 * 86_400_000));
}

beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_unit");
  vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "pk_live_unit");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
  fake.refundError = null;
  fake.refunds.length = 0;
  expect(RealStripe).toBeDefined();
});

describe("real deposits", () => {
  it("asks for a card, tags the payment and never makes two for one goal", async () => {
    const { user, id, intent } = await waiting();
    expect(intent).toMatchObject({ amount: 5000, currency: "usd", allowed_payment_method_types: ["card"], metadata: { app: "followthru", kind: "stake", challenge_id: id, user_id: user.id } });
    const before = fake.intents.size;
    expect(await createStakeIntent(user, await goal(id))).toEqual({ clientSecret: intent.client_secret });
    expect(await createStakeIntent(user, { ...(await goal(id)), stripePaymentIntentId: null })).toEqual({ clientSecret: intent.client_secret });
    expect(fake.intents.size).toBe(before);
  });

  it("starts the goal once when Stripe says it is paid, however often it says so", async () => {
    const { user, id, intent } = await paid();
    await send("payment_intent.succeeded", intent);
    expect(await goal(id)).toMatchObject({ status: "active", paymentStatus: "paid", paymentLive: true });
    expect(hasSavedCard(user)).toBe(true);
    expect((await notes(id)).filter((k) => k === "activated")).toHaveLength(1);
    expect(fake.refunds).toHaveLength(0);
  });

  it("turns away a message that Stripe didn't sign", async () => {
    const { id, intent } = await waiting();
    Object.assign(intent, { status: "succeeded" });
    expect((await send("payment_intent.succeeded", intent, "whsec_someone_else")).status).toBe(400);
    expect((await goal(id)).status).toBe("pending_payment");
  });

  it("ignores AdVizion's own payments in the same Stripe account", async () => {
    await send("payment_intent.succeeded", { id: "pi_advizion", amount: 9900, metadata: { product: "credits" } });
    await send("charge.dispute.created", { payment_intent: "pi_advizion", status: "needs_response" });
    await send("refund.failed", { payment_intent: "pi_advizion", amount: 9900, metadata: {} });
    expect(fake.refunds).toHaveLength(0);
  });

  it("sends the money straight back when the goal was discarded before the payment landed", async () => {
    const { user, id, intent } = await waiting();
    await quitChallenge(user.id, id);
    Object.assign(intent, { status: "succeeded" });
    await send("payment_intent.succeeded", intent);
    await send("payment_intent.succeeded", intent);
    expect((await goal(id)).status).toBe("cancelled");
    expect(fake.refunds).toHaveLength(1);
    expect(fake.refunds[0]).toMatchObject({ payment_intent: intent.id, amount: 5000 });
    expect((await notes(id)).filter((k) => k === "deposit_returned")).toHaveLength(1);
  });

  it("returns a second payment for a goal that is already paid", async () => {
    const { id, intent } = await paid();
    const second = { ...intent, id: "pi_second" };
    fake.intents.set("pi_second", second);
    await send("payment_intent.succeeded", second);
    expect(fake.refunds.map((r) => r.payment_intent)).toEqual(["pi_second"]);
    expect((await goal(id)).stripePaymentIntentId).toBe(intent.id);
  });

  it("refunds everything once when the goal is finished", async () => {
    const { user, id, intent } = await paid();
    await finish(user, id);
    await runTick(new Date(Date.now() + 2 * 86_400_000));
    expect(await goal(id)).toMatchObject({ status: "completed", paymentStatus: "refunded", refundedCents: 5000 });
    expect(fake.refunds).toHaveLength(1);
    expect(fake.refunds[0]).toMatchObject({ payment_intent: intent.id, amount: 5000 });
  });

  it("keeps trying when Stripe can't refund yet, and refunds once when it can", async () => {
    const { user, id } = await paid();
    fake.refundError = new Error("insufficient balance");
    await finish(user, id);
    expect((await goal(id)).paymentStatus).toBe("refund_pending");
    fake.refundError = null;
    await runTick(new Date(Date.now() + 2 * 86_400_000));
    expect((await goal(id)).paymentStatus).toBe("refunded");
    expect(fake.refunds).toHaveLength(1);
  });

  it("keeps the whole deposit when a flexible goal is quit, split 70/30", async () => {
    const { user, id } = await paid();
    await quitChallenge(user.id, id);
    await runTick();
    expect(fake.refunds).toHaveLength(0);
    const [split] = await sql("select amount_cents, charity_cents, platform_cents from ledger where challenge_id = $1 and kind = 'forfeit'", [id]);
    expect(split).toEqual({ amount_cents: 5000, charity_cents: 3500, platform_cents: 1500 });
  });

  it("tells you and the owner when the bank refuses a refund", async () => {
    const { user, id } = await paid();
    await finish(user, id);
    await send("refund.failed", fake.refunds[0]);
    await send("refund.failed", fake.refunds[0]);
    expect((await goal(id)).paymentStatus).toBe("refund_failed");
    expect((await notes(id)).filter((k) => k === "refund_failed")).toHaveLength(1);
    expect((await adminSummary()).problems).toContainEqual({ id, kind: "refund_failed", email: user.email, cents: 5000 });
  });

  it("waits for the bank before refunding a disputed deposit", async () => {
    const { user, id, intent } = await paid();
    await send("charge.dispute.created", { payment_intent: intent.id, status: "needs_response" });
    await finish(user, id);
    expect((await goal(id)).paymentStatus).toBe("refund_pending");
    expect(fake.refunds).toHaveLength(0);
    await send("charge.dispute.closed", { payment_intent: intent.id, status: "won" });
    await runTick(new Date(Date.now() + 2 * 86_400_000));
    expect((await goal(id)).paymentStatus).toBe("refunded");
    expect(fake.refunds).toHaveLength(1);
  });

  it("doesn't pay twice when the bank already took a disputed deposit back", async () => {
    const { user, id, intent } = await paid();
    await send("charge.dispute.closed", { payment_intent: intent.id, status: "lost" });
    await finish(user, id);
    expect((await goal(id)).paymentStatus).toBe("disputed");
    expect(fake.refunds).toHaveLength(0);
  });

  it("finds a payment whose message got lost before throwing the goal away", async () => {
    const { id, intent } = await waiting();
    Object.assign(intent, { status: "succeeded" });
    await sql("update challenges set created_at = now() - interval '4 days' where id = $1", [id]);
    await runTick();
    expect((await goal(id)).status).toBe("active");
  });

  it("keeps test money apart from real money", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_unit");
    const before = (await adminSummary()).live.stakesCents;
    const { user, id } = await paid();
    expect((await adminSummary()).live.stakesCents).toBe(before);
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_unit");
    expect(hasSavedCard(user)).toBe(false);
    await finish(user, id);
    expect((await goal(id)).paymentStatus).toBe("refunded");
    expect(fake.refunds).toHaveLength(0);
  });

  it("forgets the saved card when asked", async () => {
    const { user } = await paid();
    await forgetCard(user);
    expect(fake.detached).toContain("pm_card");
    expect(hasSavedCard(await reload(user))).toBe(false);
  });
});
