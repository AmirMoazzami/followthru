"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight, CreditCard, Flame, Lock, PartyPopper, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { api, errorMessage } from "@/lib/client/api";
import { PLATFORM_FEE_PERCENT } from "@/lib/catalog";
import { formatMoney, plural } from "@/lib/format";
import type { ChallengeView } from "@/lib/types";
import { Lifelines, NextMiss, Stat, formatInZone } from "./bits";
import { Countdown } from "./countdown";
import { DemoTimeMachine } from "./demo-time-machine";
import { PaymentDrawer } from "./payment-drawer";
import { TaskList } from "./task-list";

export function startLabel(c: ChallengeView): string {
  return formatInZone(c.startsAt, c.timezone, { weekday: "long", month: "short", day: "numeric" });
}

export function ChallengeCard({ challenge: c, onChanged }: { challenge: ChallengeView; onChanged: (c: ChallengeView) => void }) {
  const notStarted = c.dayIndex < 0;
  const progress = notStarted ? 0 : Math.round((c.dayNumber / c.days) * 100);
  return (
    <Card className="gap-4 bg-card/90" data-testid="challenge-card">
      <CardHeader>
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {notStarted ? `Starts ${startLabel(c)}` : `Day ${c.dayNumber} of ${c.days}`}
          {c.rigid && <Lock className="size-3.5" aria-label="Rigid goal" />}
          {c.demo && (
            <Badge variant="outline" className="border-primary/40 text-[10px] text-primary">
              Demo
            </Badge>
          )}
        </div>
        <CardTitle className="text-xl font-semibold leading-tight">
          <Link href={`/goals/${c.id}`} className="hover:underline">
            {c.title}
          </Link>
        </CardTitle>
        <CardAction>
          <Button asChild variant="ghost" size="icon" aria-label="Goal details">
            <Link href={`/goals/${c.id}`}>
              <ChevronRight />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <Progress value={progress} className="h-1.5" aria-label="Goal progress" />
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Deposit left" value={formatMoney(c.atStakeCents)} accent />
          <Stat
            label="Streak"
            value={
              <span className="inline-flex items-center gap-1">
                <Flame className="size-4 text-warning" />
                {c.streak}
              </span>
            }
          />
          <Stat label="Lifelines" value={<Lifelines left={c.lifelinesLeft} total={c.lifelines} />} />
        </div>

        <NextMiss challenge={c} />

        {c.nextDeadline && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-primary/10 px-3 py-2.5 ring-1 ring-primary/25">
            <div className="min-w-0">
              <p className="text-xs text-primary/80">Next deadline</p>
              <p className="truncate text-sm font-medium">{c.nextDeadline.title}</p>
            </div>
            <div className="shrink-0 text-right">
              <Countdown
                target={c.nextDeadline.dueAt}
                offsetMinutes={c.clockOffsetMinutes}
                className="font-mono text-lg font-semibold text-primary tabular"
              />
              <p className="text-xs text-muted-foreground">
                {formatInZone(c.nextDeadline.dueAt, c.timezone, { weekday: "short", hour: "numeric", minute: "2-digit" })}
              </p>
            </div>
          </div>
        )}

        {c.today ? (
          <TaskList challenge={c} onChanged={onChanged} />
        ) : (
          notStarted && (
            <p className="rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground">
              Your first check-in opens {startLabel(c)}. Get some rest, you&apos;re going to need it.
            </p>
          )
        )}

        {c.demo && <DemoTimeMachine challenge={c} onChanged={onChanged} />}
      </CardContent>
    </Card>
  );
}

export function PendingCard({ challenge: c, onChanged }: { challenge: ChallengeView; onChanged: () => void }) {
  const [paying, setPaying] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const discard = async () => {
    setDiscarding(true);
    try {
      await api(`/api/challenges/${c.id}/quit`, { body: {} });
      toast("Draft goal discarded");
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setDiscarding(false);
    }
  };
  return (
    <Card className="gap-3 border-warning/30 bg-warning/5 ring-warning/20" data-testid="pending-card">
      <CardHeader>
        <p className="text-xs font-medium uppercase tracking-wide text-warning">Waiting for your deposit</p>
        <CardTitle className="text-lg font-semibold">{c.title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {formatMoney(c.stakeCents)} for {plural(c.days, "day")}. Nothing counts until your deposit is in.
        </p>
        <div className="flex gap-2">
          <Button className="h-10 flex-1" onClick={() => setPaying(true)}>
            <CreditCard /> Deposit {formatMoney(c.stakeCents)}
          </Button>
          <Button variant="ghost" className="h-10" onClick={discard} disabled={discarding} aria-label="Discard draft goal">
            <Trash2 />
          </Button>
        </div>
      </CardContent>
      <PaymentDrawer
        challenge={c}
        open={paying}
        onOpenChange={setPaying}
        onPaid={() => {
          setPaying(false);
          toast.success("Deposit received. Good luck.");
          onChanged();
        }}
      />
    </Card>
  );
}

export function ResultCard({ challenge: c }: { challenge: ChallengeView }) {
  const won = c.status === "completed";
  const donated = c.forfeitedCents - Math.round((c.forfeitedCents * PLATFORM_FEE_PERCENT) / 100);
  return (
    <Link href={`/goals/${c.id}`} className="block">
      <div
        className={
          won
            ? "flex items-center gap-3 rounded-2xl bg-success/10 p-4 ring-1 ring-success/30"
            : "flex items-center gap-3 rounded-2xl bg-danger/10 p-4 ring-1 ring-danger/25"
        }
      >
        {won ? <PartyPopper className="size-6 text-success" /> : <XCircle className="size-6 text-danger" />}
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{c.title}</p>
          <p className="text-sm text-muted-foreground">
            {won
              ? `You followed through. ${formatMoney(c.refundedCents)} back${c.demo ? " (demo)" : ""}.`
              : `${c.status === "quit" ? "Quit" : "Lost"}: ${formatMoney(donated)} went to ${c.charity.name}${c.demo ? " (demo)" : ""}.`}
          </p>
        </div>
        <ChevronRight className="size-4 text-muted-foreground" />
      </div>
    </Link>
  );
}
