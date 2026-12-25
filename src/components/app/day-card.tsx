"use client";

import Link from "next/link";
import { useState } from "react";
import { AlarmClock, Check, Clock, HandCoins, Loader2, Moon, Music, Play, Shuffle, Sunrise, Timer, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { act, refreshDay, type About } from "@/components/app/check-ins";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/client/api";
import { useChallenges, useCheckIns, useDay, useMe, useTodos } from "@/lib/client/hooks";
import { haptic, openMusic } from "@/lib/client/native";
import { clockLabel, dateKey, timeKey, useNow } from "@/lib/client/plan";
import { isNight } from "@/lib/plan-hours";
import { formatMoney, plural, timeInputToMinutes } from "@/lib/format";
import type { CheckInAction, DayStartResult } from "@/lib/types";

/** Lays out today from this moment and says what comes first. */
export async function beginDay(): Promise<void> {
  try {
    const { today, carried, goal } = await api<DayStartResult>("/api/day/start", { method: "POST" });
    void haptic("success");
    const things = today.length === 0 ? "" : `${plural(today.length, "thing")} today${carried > 0 ? `, ${carried} carried over` : ""}.`;
    if (goal) {
      toast.success(`Your goal first: ${goal.title}`, { description: `By ${goal.dueLabel}, ${formatMoney(goal.atStakeCents)} on it. ${things}`.trim() });
    } else {
      toast.success(today.length === 0 ? "Your day is on" : `First up: ${today[0].title}`, {
        description: things || "Nothing is planned yet. Tell FollowThru what you need to do.",
      });
    }
  } catch (error) {
    toast.error(errorMessage(error));
  }
  await refreshDay();
}

const GOAL_FIRST_MS = 60 * 60_000;

/** The one thing to look at: start the day, what is on now, or plan tomorrow. */
export function DayCard() {
  const { data: me } = useMe();
  const { data: day } = useDay();
  const { data: plan } = useTodos();
  const { data: goals } = useChallenges();
  const { data: asks } = useCheckIns();
  const now = useNow();
  const [busy, setBusy] = useState<string | null>(null);
  if (!me || !day || !plan) return null;

  const timezone = me.user.timezone;
  const minutes = timeInputToMinutes(timeKey(now, timezone)) ?? 0;
  const evening = minutes >= day.settings.eveningMinutes || (!day.startedAt && isNight(minutes, day.settings.wakeMinutes));
  const run = async (name: string, action: () => Promise<void>) => {
    setBusy(name);
    await action();
    setBusy(null);
  };
  const icon = (name: string, idle: React.ReactNode) => (busy === name ? <Loader2 className="animate-spin" /> : idle);
  const music = day.settings.wakeMusicUrl;

  if (!day.startedAt && !evening) {
    return (
      <section className="rounded-2xl bg-primary/10 p-4 ring-1 ring-primary/25" aria-label="Your day">
        <p className="font-semibold">Ready when you are</p>
        <p className="mt-0.5 text-sm text-muted-foreground">Last night&apos;s plan and what you&apos;re carrying over get laid out from now, most important first.</p>
        <Button
          size="xl"
          className="mt-3 w-full"
          disabled={busy !== null}
          onClick={() => {
            if (music) openMusic(music);
            void run("start", beginDay);
          }}
        >
          {icon("start", music ? <Music /> : <Sunrise />)} Start my day
        </Button>
      </section>
    );
  }

  const today = dateKey(now, timezone);
  const tap = (action: CheckInAction, about: About) => () => run(action, () => act(about, action));
  const button = (action: CheckInAction, label: string, about: About, idle: React.ReactNode, main = false) => (
    <Button key={action} className="h-auto min-h-11 whitespace-normal" variant={main ? "default" : "secondary"} disabled={busy !== null} onClick={tap(action, about)}>
      {icon(action, idle)} {label}
    </Button>
  );

  // Money comes before to-dos: a late task that still counts, or a deadline within the hour.
  const goal = (goals?.live ?? [])
    .filter((c) => c.status === "active")
    .flatMap((c) => (c.today?.tasks ?? []).filter((t) => t.kind === "task").map((t) => ({ c, t, due: Date.parse(t.dueAt) - c.clockOffsetMinutes * 60_000 })))
    .filter(({ t, due }) => t.status === "overdue" || (t.status === "upcoming" && due - now < GOAL_FIRST_MS))
    .sort((a, b) => a.due - b.due)[0];
  const goalCard = goal && (
    <section className="rounded-2xl bg-primary/10 p-4 ring-1 ring-primary/40" aria-label="Your goal first">
      <p className="flex items-center gap-1.5 text-xs font-medium text-primary">
        <HandCoins className="size-3.5" /> Your goal first · {formatMoney(goal.c.atStakeCents)} on it
      </p>
      <p className="mt-1 text-lg font-semibold break-words">{goal.t.title}</p>
      <p className="text-sm text-muted-foreground">
        {goal.t.status === "overdue" ? "The deadline passed. It still saves the day if you check in before midnight." : `Due at ${goal.t.dueLabel}.`}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {button("done", "Did it", { challengeId: goal.c.id, taskId: goal.t.id }, <Check />, true)}
        {button("snooze", "Snooze 10 min", { challengeId: goal.c.id, taskId: goal.t.id }, <AlarmClock />)}
      </div>
    </section>
  );

  const rebuilt = asks?.checkIns.find((c) => c.kind === "rebuilt" && c.actions[0]?.id === "keep");
  const rebuiltCard = rebuilt && (
    <section className="flex items-center gap-3 rounded-2xl bg-card p-4 ring-1 ring-border" aria-label="Rearranged">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{rebuilt.title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{rebuilt.body}</p>
      </div>
      {button("keep", "Keep my times", { rebuildId: rebuilt.rebuildId }, <Undo2 />)}
    </section>
  );

  const open = plan.todos.filter((t) => t.status === "open" && dateKey(Date.parse(t.scheduledAt), timezone) === today);
  const current = open.filter((t) => Date.parse(t.scheduledAt) <= now).sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))[0];
  const snoozed = open.find((t) => t.snoozedCount > 0 && Date.parse(t.scheduledAt) > now);
  if (current || snoozed) {
    const todo = (current ?? snoozed)!;
    const about = { todoId: todo.id };
    const end = Date.parse(todo.scheduledAt) + todo.durationMinutes * 60_000;
    const over = end <= now;
    const waiting = !over && !todo.startedAt;
    const status = !current
      ? `Snoozed until ${clockLabel(Date.parse(todo.scheduledAt), timezone)}`
      : over
        ? `Time was up at ${clockLabel(end, timezone)}`
        : `Now, until ${clockLabel(end, timezone)}`;
    return (
      <div className="space-y-3">
        {goalCard}
        <section className="rounded-2xl bg-card p-4 ring-1 ring-primary/40" aria-label="Your day">
          <p className="flex items-center gap-1.5 text-xs font-medium text-primary">
            <Clock className="size-3.5" /> {status}
          </p>
          <p className="mt-1 text-lg font-semibold break-words">{over ? `Did you do it? ${todo.title}` : todo.title}</p>
          {waiting && <p className="text-sm text-muted-foreground">{todo.snoozedCount > 0 ? "Ready to continue your day?" : "Are you on it?"}</p>}
          <div className="mt-3 grid grid-cols-3 gap-2">
            {waiting
              ? [
                  button("on_it", todo.snoozedCount > 0 ? "I'm ready" : "I'm on it", about, <Play />, true),
                  button("snooze", "Snooze 15 min", about, null),
                  button("later", "Can't now", about, <Shuffle />),
                ]
              : [
                  button("done", "Did it", about, <Check />, true),
                  button("more", "15 more min", about, null),
                  button("later", "Not now", about, <Shuffle />),
                ]}
          </div>
          {current && !over && (
            <Button asChild variant="ghost" className="mt-2 h-10 w-full">
              <Link href={`/focus?todo=${todo.id}`}>
                <Timer /> Focus on this
              </Link>
            </Button>
          )}
        </section>
        {rebuiltCard}
      </div>
    );
  }

  if (goalCard || rebuiltCard) {
    return (
      <div className="space-y-3">
        {goalCard}
        {rebuiltCard}
      </div>
    );
  }

  if (!evening) return null;
  return (
    <section className="rounded-2xl bg-card p-4 ring-1 ring-border" aria-label="Your day">
      <p className="font-semibold">Close the day</p>
      <p className="mt-0.5 text-sm text-muted-foreground">Say how it went and what tomorrow needs. It gets planned while you talk it out.</p>
      <Button asChild size="xl" variant="secondary" className="mt-3 w-full">
        <Link href="/plan?tab=journal">
          <Moon /> Plan my next day
        </Link>
      </Button>
    </section>
  );
}
