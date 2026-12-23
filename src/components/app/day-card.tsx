"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Clock, Loader2, Moon, Music, Shuffle, Sunrise } from "lucide-react";
import { toast } from "sonner";
import { mutate } from "swr";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/client/api";
import { useDay, useMe, useTodos } from "@/lib/client/hooks";
import { haptic, openMusic } from "@/lib/client/native";
import { clockLabel, dateKey, timeKey, useNow } from "@/lib/client/plan";
import { isNight } from "@/lib/plan-hours";
import { plural, timeInputToMinutes } from "@/lib/format";
import type { DayStartResult, TodoView } from "@/lib/types";

/** Lays out today from this moment and says what comes first. */
export async function beginDay(): Promise<void> {
  try {
    const { today, carried } = await api<DayStartResult>("/api/day/start", { method: "POST" });
    void haptic("success");
    toast.success(today.length === 0 ? "Your day is on" : `First up: ${today[0].title}`, {
      description:
        today.length === 0
          ? "Nothing is planned yet. Tell FollowThru what you need to do."
          : `${plural(today.length, "thing")} today${carried > 0 ? `, ${carried} carried over` : ""}.`,
    });
  } catch (error) {
    toast.error(errorMessage(error));
  }
  await Promise.all([mutate("/api/day"), mutate("/api/todos")]);
}

export async function answerTodo(todo: Pick<TodoView, "id">, answer: "done" | "more" | "later"): Promise<void> {
  try {
    await api(`/api/todos/${todo.id}/answer`, { body: { answer } });
    void haptic(answer === "done" ? "success" : "light");
  } catch (error) {
    toast.error(errorMessage(error));
  }
  await mutate("/api/todos");
}

/** The one thing to look at: start the day, what is on now, or plan tomorrow. */
export function DayCard() {
  const { data: me } = useMe();
  const { data: day } = useDay();
  const { data: plan } = useTodos();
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
  const current = plan.todos
    .filter((t) => t.status === "open" && Date.parse(t.scheduledAt) <= now && dateKey(Date.parse(t.scheduledAt), timezone) === today)
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))[0];
  if (current) {
    const end = Date.parse(current.scheduledAt) + current.durationMinutes * 60_000;
    const over = end <= now;
    return (
      <section className="rounded-2xl bg-card p-4 ring-1 ring-primary/40" aria-label="Your day">
        <p className="flex items-center gap-1.5 text-xs font-medium text-primary">
          <Clock className="size-3.5" /> {over ? `Time was up at ${clockLabel(end, timezone)}` : `Now, until ${clockLabel(end, timezone)}`}
        </p>
        <p className="mt-1 text-lg font-semibold break-words">{over ? `Did you do it? ${current.title}` : current.title}</p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <Button className="h-11" disabled={busy !== null} onClick={() => run("done", () => answerTodo(current, "done"))}>
            {icon("done", <Check />)} Did it
          </Button>
          <Button className="h-11" variant="secondary" disabled={busy !== null} onClick={() => run("more", () => answerTodo(current, "more"))}>
            {icon("more", null)} 15 more min
          </Button>
          <Button className="h-11" variant="secondary" disabled={busy !== null} onClick={() => run("later", () => answerTodo(current, "later"))}>
            {icon("later", <Shuffle />)} Not now
          </Button>
        </div>
      </section>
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
