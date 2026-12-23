"use client";

import { RefreshCw } from "lucide-react";
import useSWR from "swr";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader, Stat } from "@/components/app/bits";
import { ApiError, errorMessage, fetcher } from "@/lib/client/api";
import { formatMoney } from "@/lib/format";

interface Totals {
  stakesCents: number;
  heldCents: number;
  refundedCents: number;
  forfeitedCents: number;
  charityCents: number;
  platformCents: number;
}

interface Summary {
  users: number;
  bets: Record<string, number>;
  live: Totals;
  demo: Totals;
  pendingRefunds: number;
  byCharity: { id: string; name: string; cents: number }[];
}

function MoneyBlock({ title, totals }: { title: string; totals: Totals }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold tracking-wide text-muted-foreground uppercase">{title}</h2>
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Held for active goals" value={formatMoney(totals.heldCents)} accent />
        <Stat label="Refunded" value={formatMoney(totals.refundedCents)} />
        <Stat label="Owed to charities" value={formatMoney(totals.charityCents)} />
        <Stat label="FollowThru 30%" value={formatMoney(totals.platformCents)} />
      </div>
    </section>
  );
}

export function AdminScreen() {
  const { data: summary, error, isLoading, mutate } = useSWR<Summary>("/api/admin/summary", fetcher, {
    shouldRetryOnError: false,
  });
  const message = error instanceof ApiError && error.status === 403 ? "This page is for admins." : error ? errorMessage(error) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Money"
        subtitle={summary ? `${summary.users} real accounts` : "Deposits, refunds and what is owed."}
        action={
          <Button size="sm" variant="ghost" onClick={() => mutate()} aria-label="Refresh">
            <RefreshCw />
          </Button>
        }
      />
      {isLoading && <Skeleton className="h-48 w-full rounded-2xl" />}
      {message && (
        <Alert variant="destructive">
          <AlertTitle>Unavailable</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
      {summary && (
        <>
          <MoneyBlock title="Live, charged by Stripe" totals={summary.live} />
          <MoneyBlock title="Demo, sample money" totals={summary.demo} />
          {summary.pendingRefunds > 0 && (
            <Alert>
              <AlertDescription>{summary.pendingRefunds} refunds are still retrying with Stripe.</AlertDescription>
            </Alert>
          )}
          <section>
            <h2 className="mb-2 text-sm font-semibold tracking-wide text-muted-foreground uppercase">By charity, live money</h2>
            {summary.byCharity.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing forfeited yet.</p>
            ) : (
              <ul className="divide-y divide-border rounded-2xl bg-card ring-1 ring-border">
                {summary.byCharity.map((row) => (
                  <li key={row.id} className="flex items-center justify-between px-4 py-3 text-sm">
                    <span>{row.name}</span>
                    <span className="font-mono font-semibold tabular">{formatMoney(row.cents)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <p className="text-xs text-muted-foreground">
            Goals: {Object.entries(summary.bets).map(([status, count]) => `${count} ${status}`).join(" · ") || "none yet"}.
            Charity totals are what FollowThru owes each charity from forfeited deposits. Payouts to charities are made from
            this ledger.
          </p>
        </>
      )}
    </div>
  );
}
