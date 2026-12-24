import "server-only";
import { charityById } from "@/lib/catalog";
import { sql } from "./db";

export interface MoneyTotals {
  stakesCents: number;
  heldCents: number;
  refundedCents: number;
  forfeitedCents: number;
  charityCents: number;
  platformCents: number;
}

export interface AdminSummary {
  users: number;
  bets: Record<string, number>;
  live: MoneyTotals;
  demo: MoneyTotals;
  pendingRefunds: number;
  /** Real deposits someone has to look at: a refund the bank refused, or a bank dispute. */
  problems: { id: string; kind: "refund_failed" | "dispute"; email: string; cents: number }[];
  byCharity: { id: string; name: string; cents: number }[];
}

// Payments made with Stripe's test keys are not money.
const REAL = "c.payment_mode = 'stripe' and c.payment_live is not false";

async function totals(which: string): Promise<MoneyTotals> {
  const [ledger] = await sql<Record<string, number>>(
    `select coalesce(sum(l.amount_cents) filter (where l.kind = 'stake'), 0)::int as stakes,
            coalesce(sum(l.amount_cents) filter (where l.kind = 'refund'), 0)::int as refunded,
            coalesce(sum(l.amount_cents) filter (where l.kind in ('penalty', 'forfeit')), 0)::int as forfeited,
            coalesce(sum(l.charity_cents), 0)::int as charity,
            coalesce(sum(l.platform_cents), 0)::int as platform
       from ledger l join challenges c on c.id = l.challenge_id
      where ${which}`,
  );
  const [held] = await sql<{ held: number }>(
    `select coalesce(sum(stake_cents - forfeited_cents), 0)::int as held
       from challenges c where (${which}) and c.status = 'active'`,
  );
  return {
    stakesCents: ledger.stakes,
    heldCents: held.held,
    refundedCents: ledger.refunded,
    forfeitedCents: ledger.forfeited,
    charityCents: ledger.charity,
    platformCents: ledger.platform,
  };
}

export async function adminSummary(): Promise<AdminSummary> {
  const [{ users }] = await sql<{ users: number }>("select count(*)::int as users from users where provider <> 'demo'");
  const statusRows = await sql<{ status: string; count: number }>(
    "select status, count(*)::int as count from challenges group by status",
  );
  const [{ pending }] = await sql<{ pending: number }>(
    `select count(*)::int as pending from challenges c where ${REAL} and c.payment_status = 'refund_pending'`,
  );
  const charityRows = await sql<{ charity_id: string; cents: number }>(
    `select l.charity_id, sum(l.charity_cents)::int as cents
       from ledger l join challenges c on c.id = l.challenge_id
      where ${REAL} and l.kind in ('penalty', 'forfeit')
      group by l.charity_id order by cents desc`,
  );
  const problems = await sql<{ id: string; kind: "refund_failed" | "dispute"; email: string; cents: number }>(
    `select c.id, case when c.payment_status = 'refund_failed' then 'refund_failed' else 'dispute' end as kind, u.email,
            case when c.payment_status = 'refund_failed' then c.refunded_cents else c.stake_cents end as cents
       from challenges c join users u on u.id = c.user_id
      where ${REAL} and (c.payment_status = 'refund_failed' or c.dispute_status in ('open', 'lost'))
      order by c.created_at desc limit 50`,
  );
  return {
    users,
    bets: Object.fromEntries(statusRows.map((r) => [r.status, r.count])),
    live: await totals(REAL),
    demo: await totals("c.payment_mode = 'demo' or c.payment_live is false"),
    pendingRefunds: pending,
    problems,
    byCharity: charityRows.map((r) => ({ id: r.charity_id, name: charityById(r.charity_id).name, cents: r.cents })),
  };
}
