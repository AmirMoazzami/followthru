"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader, SectionTitle } from "@/components/app/bits";
import { TaskStatusIcon } from "@/components/app/status";
import { errorMessage } from "@/lib/client/api";
import { useChallenges, useMe } from "@/lib/client/hooks";
import { formatMoney } from "@/lib/format";
import type { CalendarDayView, ChallengeView } from "@/lib/types";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function monthCells(year: number, month: number) {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const lead = (first + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= count; day++) cells.push(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function shiftMonth(year: number, month: number, by: number) {
  const date = new Date(Date.UTC(year, month - 1 + by, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

const DOT: Record<string, string> = {
  perfect: "bg-success",
  late: "bg-warning",
  missed: "bg-danger",
  today: "bg-primary",
  upcoming: "bg-muted-foreground/40",
};

export function CalendarScreen() {
  const { data: me } = useMe();
  const { data, error, isLoading, mutate } = useChallenges();
  const timezone = me?.user.timezone ?? "UTC";
  const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [cursor, setCursor] = useState(() => {
    const [year, month] = todayKey.split("-").map(Number);
    return { year, month };
  });
  const [selected, setSelected] = useState(todayKey);

  const byDate = useMemo(() => {
    const map = new Map<string, { challenge: ChallengeView; day: CalendarDayView }[]>();
    for (const challenge of [...(data?.live ?? []), ...(data?.history ?? [])]) {
      for (const day of challenge.calendar) {
        const list = map.get(day.date) ?? [];
        list.push({ challenge, day });
        map.set(day.date, list);
      }
    }
    return map;
  }, [data]);

  const cells = monthCells(cursor.year, cursor.month);
  const monthLabel = new Date(Date.UTC(cursor.year, cursor.month - 1, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const selectedEntries = byDate.get(selected) ?? [];

  const upcoming = (data?.live ?? [])
    .filter((c) => c.status === "active" && c.nextDeadline)
    .map((c) => ({ challenge: c, deadline: c.nextDeadline! }))
    .sort((a, b) => a.deadline.dueAt.localeCompare(b.deadline.dueAt));

  return (
    <div className="space-y-6">
      <PageHeader title="Calendar" subtitle="Every deadline, across every goal." />

      {isLoading && <Skeleton className="h-80 w-full rounded-2xl" />}
      {error && !data && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t load your calendar</AlertTitle>
          <AlertDescription className="flex items-center justify-between gap-3">
            {errorMessage(error)}
            <Button size="sm" variant="secondary" onClick={() => mutate()}><RefreshCw /> Retry</Button>
          </AlertDescription>
        </Alert>
      )}

      {data && (
        <div className="space-y-6 lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
          <section className="rounded-2xl bg-card p-4 ring-1 ring-border lg:p-6">
            <div className="mb-3 flex items-center justify-between">
              <Button variant="ghost" size="sm" onClick={() => setCursor(shiftMonth(cursor.year, cursor.month, -1))} aria-label="Previous month">
                ‹
              </Button>
              <h2 className="text-sm font-semibold">{monthLabel}</h2>
              <Button variant="ghost" size="sm" onClick={() => setCursor(shiftMonth(cursor.year, cursor.month, 1))} aria-label="Next month">
                ›
              </Button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
              {WEEKDAYS.map((d) => (
                <div key={d} className="py-1">{d}</div>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {cells.map((date, i) => {
                if (!date) return <div key={`e${i}`} />;
                const entries = byDate.get(date) ?? [];
                const states = [...new Set(entries.map((e) => e.day.state))];
                const isSelected = date === selected;
                const isToday = date === todayKey;
                return (
                  <button
                    key={date}
                    type="button"
                    onClick={() => setSelected(date)}
                    aria-pressed={isSelected}
                    aria-label={date}
                    className={`flex aspect-square flex-col items-center justify-center rounded-lg text-xs tabular ${
                      isSelected ? "bg-primary text-primary-foreground" : isToday ? "ring-1 ring-primary" : "hover:bg-muted"
                    }`}
                  >
                    {Number(date.slice(8))}
                    <span className="mt-0.5 flex h-1.5 gap-0.5">
                      {states.slice(0, 3).map((state) => (
                        <span key={state} className={`size-1.5 rounded-full ${isSelected ? "bg-primary-foreground" : DOT[state] ?? "bg-muted-foreground/40"}`} />
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="space-y-6">
          <section>
            <SectionTitle>
              {new Date(`${selected}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })}
            </SectionTitle>
            {selectedEntries.length === 0 ? (
              <p className="rounded-2xl bg-muted/40 p-4 text-sm text-muted-foreground">Nothing scheduled. A rest day, or no goal covering it.</p>
            ) : (
              <ul className="space-y-2">
                {selectedEntries.flatMap(({ challenge, day }) =>
                  day.tasks.length === 0
                    ? []
                    : day.tasks.map((task) => (
                        <li key={`${challenge.id}-${task.taskId}`}>
                          <Link href={`/goals/${challenge.id}`} className="flex items-center gap-3 rounded-xl bg-card px-3 py-2.5 ring-1 ring-border">
                            <TaskStatusIcon status={task.status} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{task.title}</span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {challenge.title} · {task.dueLabel}
                                {task.penaltyCents > 0 && ` · ${formatMoney(task.penaltyCents)} lost`}
                              </span>
                            </span>
                          </Link>
                        </li>
                      )),
                )}
              </ul>
            )}
          </section>

          {upcoming.length > 0 && (
            <section>
              <SectionTitle>Coming up</SectionTitle>
              <ul className="space-y-2">
                {upcoming.map(({ challenge, deadline }) => (
                  <li key={challenge.id}>
                    <Link href={`/goals/${challenge.id}`} className="flex items-center justify-between gap-3 rounded-xl bg-card px-3 py-2.5 ring-1 ring-border">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{deadline.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{challenge.title}</span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: challenge.timezone }).format(new Date(deadline.dueAt))}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          </div>
        </div>
      )}
    </div>
  );
}
