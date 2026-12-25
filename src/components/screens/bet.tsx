"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  CalendarPlus,
  Copy,
  ExternalLink,
  Flag,
  Loader2,
  Lock,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DemoTimeMachine } from "@/components/app/demo-time-machine";
import { Lifelines, NextMiss, SectionTitle, Stat, formatInZone } from "@/components/app/bits";
import { Countdown } from "@/components/app/countdown";
import { PaymentDrawer } from "@/components/app/payment-drawer";
import { QuitDialog } from "@/components/app/quit-dialog";
import { DAY_STATE_STYLES } from "@/components/app/status";
import { TaskList } from "@/components/app/task-list";
import { ToldYouSo } from "@/components/app/win-card";
import { api, errorMessage } from "@/lib/client/api";
import { useChallenge } from "@/lib/client/hooks";
import { openExternal } from "@/lib/client/native";
import { PLATFORM_FEE_PERCENT } from "@/lib/catalog";
import { forfeitRule } from "@/lib/forfeit";
import { formatMoney, plural } from "@/lib/format";
import type { ChallengeView, LedgerEntryView } from "@/lib/types";

const STATUS_LABEL: Record<string, string> = {
  active: "In progress",
  pending_payment: "Waiting for your deposit",
  completed: "You followed through",
  failed: "Goal missed",
  quit: "You quit",
  cancelled: "Cancelled",
};

function ledgerLabel(entry: LedgerEntryView) {
  if (entry.kind === "stake") return "Deposit made";
  if (entry.kind === "refund") return "Refunded to you";
  if (entry.kind === "penalty") return "Late penalty";
  return "Forfeited";
}

function readOrigin() {
  return typeof window === "undefined" ? "" : window.location.origin;
}

export function BetScreen() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const origin = useSyncExternalStore(() => () => {}, readOrigin, () => "");
  const { data, error, isLoading, mutate } = useChallenge(params.id);
  const [quitOpen, setQuitOpen] = useState(false);
  const [paying, setPaying] = useState(search.get("paid") === "1");
  const [confirming, setConfirming] = useState(search.get("paid") === "1");

  useEffect(() => {
    if (search.get("paid") !== "1" || !params.id) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await api<{ status: string; challenge?: ChallengeView }>(`/api/challenges/${params.id}/pay/confirm`, {
          body: {},
        });
        if (!cancelled && res.challenge) {
          await mutate({ challenge: res.challenge, ledger: data?.ledger ?? [] }, { revalidate: true });
          if (res.status === "active") toast.success("Payment received. Your goal is live.");
        }
      } catch (e) {
        if (!cancelled) toast.error(errorMessage(e));
      } finally {
        if (!cancelled) {
          setConfirming(false);
          setPaying(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // confirm once on return from a redirect-based payment
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  if (isLoading || confirming) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t open this goal</AlertTitle>
        <AlertDescription className="flex items-center justify-between gap-3">
          {error ? errorMessage(error) : "Not found."}
          <Button size="sm" variant="secondary" onClick={() => mutate()}>
            <RefreshCw /> Retry
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const c = data.challenge;
  const apply = (updated: ChallengeView) => {
    void mutate({ ...data, challenge: updated }, { revalidate: true });
  };
  const donated = c.forfeitedCents - Math.round((c.forfeitedCents * PLATFORM_FEE_PERCENT) / 100);
  const calendarUrl = origin && c.calendarPath ? `${origin}${c.calendarPath}` : null;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          <span>{STATUS_LABEL[c.status] ?? c.status}</span>
          {c.demo && (
            <Badge variant="outline" className="border-primary/40 text-[10px] text-primary">
              Demo
            </Badge>
          )}
          <span>· {c.category}</span>
          {c.rigid && (
            <Badge variant="outline" className="text-[10px]">
              <Lock /> Rigid
            </Badge>
          )}
        </div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{c.title}</h1>
        {c.why && <p className="mt-1 text-sm text-muted-foreground">&ldquo;{c.why}&rdquo;</p>}
      </div>

      {c.status === "completed" && (
        <div className="rounded-2xl bg-success/10 p-4 ring-1 ring-success/30">
          <p className="font-semibold text-success">You followed through.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatMoney(c.refundedCents)} is back with you{c.demo ? " (demo: nothing was charged)" : ""}.
            {c.forfeitedCents > 0 && ` ${formatMoney(donated)} from late and missed days went to ${c.charity.name}.`}
          </p>
        </div>
      )}
      <ToldYouSo challenge={c} />
      {(c.status === "failed" || c.status === "quit") && (
        <div className="rounded-2xl bg-danger/10 p-4 ring-1 ring-danger/30">
          <p className="font-semibold text-danger">{c.status === "quit" ? "You quit this goal." : "You missed this goal."}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatMoney(donated)} went to {c.charity.name}
            {c.demo ? " (demo: no real donation was sent)" : ""}.{" "}
            <Link href={`/new`} className="font-medium text-foreground underline">
              Start again.
            </Link>{" "}
            Win the next one and it counts as a comeback.
          </p>
        </div>
      )}
      {c.status === "pending_payment" && (
        <div className="rounded-2xl bg-warning/10 p-4 ring-1 ring-warning/30">
          <p className="font-semibold">Your deposit isn&apos;t in yet.</p>
          <Button className="mt-3 h-11" onClick={() => setPaying(true)}>
            Deposit {formatMoney(c.stakeCents)}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={c.status === "completed" ? "Refunded" : "Deposit left"} value={formatMoney(c.atStakeCents)} accent />
        <Stat label="Forfeited" value={formatMoney(c.forfeitedCents)} />
        <Stat label="Streak" value={plural(c.streak, "day")} />
        <Stat label="Lifelines" value={<Lifelines left={c.lifelinesLeft} total={c.lifelines} />} />
      </div>

      {c.status === "active" && c.nextDeadline && (
        <div className="flex items-center justify-between rounded-2xl bg-primary/10 px-4 py-3 ring-1 ring-primary/25">
          <div>
            <p className="text-xs text-primary/80">Next deadline</p>
            <p className="font-medium">{c.nextDeadline.title}</p>
          </div>
          <Countdown
            target={c.nextDeadline.dueAt}
            offsetMinutes={c.clockOffsetMinutes}
            className="font-mono text-2xl font-semibold text-primary tabular"
          />
        </div>
      )}

      <NextMiss challenge={c} />

      <div className="space-y-6 lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
      <div className="space-y-6">
      {c.today && (
        <section>
          <SectionTitle>Today</SectionTitle>
          <TaskList challenge={c} onChanged={apply} />
        </section>
      )}

      <section>
        <SectionTitle>All {c.days} days</SectionTitle>
        <div className="grid grid-cols-7 gap-1.5 lg:grid-cols-10">
          {c.calendar.map((day) => (
            <div
              key={day.date}
              title={`${day.date}: ${day.state}`}
              className={`flex aspect-square items-center justify-center rounded-lg text-xs font-medium tabular ${DAY_STATE_STYLES[day.state]}`}
            >
              {Number(day.date.slice(8))}
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {c.stats.perfectDays} perfect {c.stats.perfectDays === 1 ? "day" : "days"} · {c.stats.lateCount} late ·{" "}
          {c.stats.missedCount} missed · {Math.round(c.stats.completionRate * 100)}% done
        </p>
      </section>

      </div>
      <div className="space-y-6">
      <section>
        <SectionTitle>The rules you agreed to</SectionTitle>
        <dl className="divide-y divide-border rounded-2xl bg-card ring-1 ring-border">
          {[
            ["Deposit", formatMoney(c.stakeCents)],
            ["Runs", `${formatInZone(c.startsAt, c.timezone, { month: "short", day: "numeric" })} to ${formatInZone(c.endsAt, c.timezone, { month: "short", day: "numeric" })}`],
            ["Late penalty", c.latePenaltyPct === 0 ? "Off" : `${formatMoney(c.latePenaltyCents)} per late task`],
            ["Kind of goal", c.rigid ? "Rigid: no way out" : "Flexible: you can opt out"],
            ["Lifelines", c.lifelines === 0 ? "None" : `${plural(c.lifelines, "missed day")} free`],
            ["Missed days", forfeitRule(c)],
            ["Charity", c.charity.name],
            ["Split on anything you lose", `${100 - PLATFORM_FEE_PERCENT}% charity, ${PLATFORM_FEE_PERCENT}% FollowThru`],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 px-4 py-2.5 text-sm">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {data.ledger.length > 0 && (
        <section>
          <SectionTitle>Money</SectionTitle>
          <ul className="divide-y divide-border rounded-2xl bg-card ring-1 ring-border">
            {data.ledger.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{ledgerLabel(entry)}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {entry.note}
                    {entry.charityCents > 0 && ` · ${formatMoney(entry.charityCents)} charity, ${formatMoney(entry.platformCents)} FollowThru`}
                  </p>
                </div>
                <span className={`shrink-0 whitespace-nowrap font-mono text-sm font-semibold tabular ${entry.kind === "refund" || entry.kind === "stake" ? "text-foreground" : "text-danger"}`}>
                  {entry.kind === "stake" || entry.kind === "refund" ? "" : "−"}
                  {formatMoney(entry.amountCents)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {c.status === "active" && calendarUrl && (
        <section>
          <SectionTitle>Alarms on your calendar</SectionTitle>
          <p className="mb-3 text-sm text-muted-foreground">
            Subscribing adds every remaining deadline, with an alarm {c.tasks[0]?.remindMinutes || 30} minutes before. The
            link is private to you.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => openExternal(calendarUrl.replace("https://", "webcal://").replace("http://", "webcal://"))}>
              <CalendarPlus /> Subscribe
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                void navigator.clipboard.writeText(calendarUrl);
                toast.success("Calendar link copied");
              }}
            >
              <Copy /> Copy link
            </Button>
            <Button variant="ghost" onClick={() => openExternal(calendarUrl)}>
              <ExternalLink /> Download .ics
            </Button>
          </div>
        </section>
      )}

      {c.demo && c.status === "active" && <DemoTimeMachine challenge={c} onChanged={apply} />}

      {c.status === "active" && c.rigid && (
        <p className="flex items-start gap-2 rounded-2xl bg-card p-4 text-sm text-muted-foreground ring-1 ring-border">
          <Lock className="mt-0.5 size-4 shrink-0" /> You made this goal rigid, so it can&apos;t be quit or changed. Finish it and {formatMoney(c.atStakeCents)} comes back.
        </p>
      )}
      {c.status === "active" && !c.rigid && (
        <Button variant="destructive" className="h-11 w-full" onClick={() => setQuitOpen(true)}>
          <Flag /> Quit this goal
        </Button>
      )}
      {c.status === "pending_payment" && (
        <Button
          variant="ghost"
          className="w-full"
          onClick={async () => {
            try {
              await api(`/api/challenges/${c.id}/quit`, { body: {} });
              toast("Draft goal discarded");
              router.push("/today");
            } catch (e) {
              toast.error(errorMessage(e));
            }
          }}
        >
          Discard this draft
        </Button>
      )}
      </div>
      </div>

      <QuitDialog challenge={c} open={quitOpen} onOpenChange={setQuitOpen} onQuit={apply} />
      <PaymentDrawer
        challenge={c}
        open={paying && c.status === "pending_payment"}
        onOpenChange={setPaying}
        onPaid={(updated) => {
          setPaying(false);
          apply(updated);
          toast.success("Deposit received.");
        }}
      />
      {confirming && (
        <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Confirming your payment
        </p>
      )}
    </div>
  );
}
