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
  byCharity: { id: string; name: string; cents: number }[];
}

async function totals(mode: "stripe" | "demo"): Promise<MoneyTotals> {
  const [ledger] = await sql<Record<string, number>>(
    `select coalesce(sum(l.amount_cents) filter (where l.kind = 'stake'), 0)::int as stakes,
            coalesce(sum(l.amount_cents) filter (where l.kind = 'refund'), 0)::int as refunded,
            coalesce(sum(l.amount_cents) filter (where l.kind in ('penalty', 'forfeit')), 0)::int as forfeited,
            coalesce(sum(l.charity_cents), 0)::int as charity,
            coalesce(sum(l.platform_cents), 0)::int as platform
       from ledger l join challenges c on c.id = l.challenge_id
      where c.payment_mode = $1`,
    [mode],
  );
  const [held] = await sql<{ held: number }>(
    `select coalesce(sum(stake_cents - forfeited_cents), 0)::int as held
       from challenges where payment_mode = $1 and status = 'active'`,
    [mode],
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
    "select count(*)::int as pending from challenges where payment_status = 'refund_pending'",
  );
  const charityRows = await sql<{ charity_id: string; cents: number }>(
    `select l.charity_id, sum(l.charity_cents)::int as cents
       from ledger l join challenges c on c.id = l.challenge_id
      where c.payment_mode = 'stripe' and l.kind in ('penalty', 'forfeit')
      group by l.charity_id order by cents desc`,
  );
  return {
    users,
    bets: Object.fromEntries(statusRows.map((r) => [r.status, r.count])),
    live: await totals("stripe"),
    demo: await totals("demo"),
    pendingRefunds: pending,
    byCharity: charityRows.map((r) => ({ id: r.charity_id, name: charityById(r.charity_id).name, cents: r.cents })),
  };
}
