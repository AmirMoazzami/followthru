"use client";

import { useEffect, useState } from "react";
import type { ChallengeView, TodoView } from "@/lib/types";

/** The current time, refreshed twice a minute so countdowns and overdue items stay right. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function dateKey(at: number, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}

export function timeKey(at: number, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(new Date(at));
}

export function nextDateKey(key: string): string {
  return new Date(Date.parse(`${key}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

export function clockLabel(at: number, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", minute: "2-digit" }).format(new Date(at));
}

export function dayLabel(key: string, todayKey: string): string {
  if (key === todayKey) return "Today";
  if (key === nextDateKey(todayKey)) return "Tomorrow";
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
}

export function whenLabel(iso: string, timezone: string, now: number): string {
  const at = Date.parse(iso);
  return `${dayLabel(dateKey(at, timezone), dateKey(now, timezone))} at ${clockLabel(at, timezone)}`;
}

/** Everything due today, to-dos and bet tasks together, plus whatever comes next. */
export function dayProgress(todos: TodoView[], live: ChallengeView[], timezone: string, now: number) {
  const today = dateKey(now, timezone);
  const mine = todos.filter((t) => t.status === "done" || dateKey(Date.parse(t.scheduledAt), timezone) <= today);
  const bets = live
    .filter((c) => c.status === "active")
    .flatMap((c) => (c.today?.tasks ?? []).filter((t) => t.status !== "excused").map((t) => ({ ...t, offset: c.clockOffsetMinutes * 60_000 })));
  const next = [
    ...mine.filter((t) => t.status === "open").map((t) => ({ title: t.title, at: Date.parse(t.scheduledAt) })),
    ...bets.filter((t) => t.status === "upcoming").map((t) => ({ title: t.title, at: Date.parse(t.dueAt) - t.offset })),
  ]
    .filter((t) => t.at > now)
    .sort((a, b) => a.at - b.at)[0];
  return {
    total: mine.length + bets.length,
    done: mine.filter((t) => t.status === "done").length + bets.filter((t) => t.status === "done" || t.status === "late").length,
    next: next ?? null,
  };
}
