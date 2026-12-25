"use client";

import Link from "next/link";
import { ArrowRight, Dumbbell, HandCoins, Plus, RefreshCw, Sparkles, Sunrise, Wine } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ChallengeCard, PendingCard, ResultCard } from "@/components/app/challenge-card";
import { PageHeader, SectionTitle } from "@/components/app/bits";
import { AffirmationCard } from "@/components/app/affirmation-card";
import { DayCard } from "@/components/app/day-card";
import { DayCounter } from "@/components/app/day-counter";
import { FocusCard } from "@/components/app/focus";
import { errorMessage } from "@/lib/client/api";
import { useChallenges, useMe } from "@/lib/client/hooks";
import { MAX_ACTIVE_BETS } from "@/lib/catalog";
import { formatMoney } from "@/lib/format";
import type { ChallengeView } from "@/lib/types";

const QUICK_STARTS = [
  { id: "workout", label: "Work out daily", icon: Dumbbell },
  { id: "early-riser", label: "Wake up at 6", icon: Sunrise },
  { id: "no-alcohol", label: "No alcohol", icon: Wine },
  { id: "deep-work", label: "Build my business", icon: Sparkles },
];

function greeting(timezone: string) {
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: timezone }).format(new Date()));
  if (hour < 5) return "Still up";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function TodayScreen() {
  const { data: me } = useMe();
  const { data, error, isLoading, mutate } = useChallenges();
  const timezone = me?.user.timezone ?? "UTC";
  const firstName = me?.user.name.split(/\s+/)[0];

  const replace = (updated: ChallengeView) => {
    void mutate(
      (current) =>
        current && {
          ...current,
          live: current.live.map((c) => (c.id === updated.id ? updated : c)).filter((c) => c.status === "active" || c.status === "pending_payment"),
          history: updated.status === "active" ? current.history : [updated, ...current.history.filter((c) => c.id !== updated.id)],
        },
      { revalidate: true },
    );
  };

  // The most money first.
  const active = (data?.live.filter((c) => c.status === "active") ?? []).sort((a, b) => b.atStakeCents - a.atStakeCents);
  const pending = data?.live.filter((c) => c.status === "pending_payment") ?? [];
  const recent = (data?.history ?? []).slice(0, 5);

  // Phones show one column, in the numbered order. Big screens show two.
  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-start">
      <div className="-mb-5 lg:col-span-2">
        <PageHeader
          title={`${greeting(timezone)}${firstName && firstName.toLowerCase() !== "demo" ? `, ${firstName}` : ""}`}
          subtitle={new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: timezone }).format(new Date())}
        />
      </div>

      <div className="contents lg:block lg:space-y-6">
        <div className="order-1 empty:hidden">
          <DayCard />
        </div>
        <div className="order-3 space-y-6 empty:hidden">
          {isLoading && (
            <div className="space-y-4" aria-busy="true">
              <Skeleton className="h-72 w-full rounded-2xl" />
              <Skeleton className="h-20 w-full rounded-2xl" />
            </div>
          )}

          {error && !data && (
            <Alert variant="destructive">
              <AlertTitle>Couldn&apos;t load your goals</AlertTitle>
              <AlertDescription className="flex items-center justify-between gap-3">
                {errorMessage(error)}
                <Button size="sm" variant="secondary" onClick={() => mutate()}>
                  <RefreshCw /> Retry
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {pending.map((c) => (
            <PendingCard key={c.id} challenge={c} onChanged={() => mutate()} />
          ))}

          {active.length > 0 && (
            <section className="space-y-4" aria-label="Your goals">
              {active.length > 1 && (
                <SectionTitle action={<span className="text-sm font-semibold text-primary tabular">{formatMoney(active.reduce((sum, c) => sum + c.atStakeCents, 0))} on {active.length} goals</span>}>
                  Your goals
                </SectionTitle>
              )}
              {active.map((c) => (
                <ChallengeCard key={c.id} challenge={c} onChanged={replace} />
              ))}
              {active.length + pending.length < MAX_ACTIVE_BETS && (
                <Button asChild variant="secondary" className="h-11 w-full">
                  <Link href="/new"><Plus /> Add another goal</Link>
                </Button>
              )}
            </section>
          )}
        </div>
        <div className="order-5 empty:hidden">
          {data && active.length === 0 && pending.length === 0 && (
            <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-primary/20 via-card to-card p-6 ring-1 ring-primary/25">
              <HandCoins className="size-10 text-primary" />
              <h2 className="mt-4 text-2xl font-semibold tracking-tight">No active goal.</h2>
              <p className="mt-2 text-muted-foreground">
                Pick the thing you keep putting off. Make a deposit. Follow through and you get every cent back. Slack off and
                it goes to cancer research.
              </p>
              <Button asChild size="xl" className="mt-5 w-full">
                <Link href="/new">
                  Deposit and start <ArrowRight />
                </Link>
              </Button>
              <div className="mt-5 grid grid-cols-2 gap-2">
                {QUICK_STARTS.map(({ id, label, icon: Icon }) => (
                  <Link
                    key={id}
                    href={`/new?template=${id}`}
                    className="flex items-center gap-2 rounded-xl bg-background/50 px-3 py-2.5 text-sm font-medium ring-1 ring-border hover:ring-primary/40"
                  >
                    <Icon className="size-4 text-primary" /> {label}
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      <div className="contents lg:block lg:space-y-6">
        <div className="order-2 empty:hidden">
          <FocusCard />
        </div>
        <div className="order-4 space-y-6">
          <Link href="/plan" className="block rounded-2xl" aria-label="Open your plan">
            <DayCounter />
          </Link>

          <AffirmationCard />
        </div>
        <div className="order-6 empty:hidden">
          {recent.length > 0 && (
            <section>
              <SectionTitle>Recent results</SectionTitle>
              <div className="space-y-2">
                {recent.map((c) => (
                  <ResultCard key={c.id} challenge={c} />
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
