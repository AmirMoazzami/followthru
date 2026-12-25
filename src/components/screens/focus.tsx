"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Check, Loader2, Play, RefreshCw, ShieldAlert, Square } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { PageHeader, Stat } from "@/components/app/bits";
import { refreshDay } from "@/components/app/check-ins";
import { DistractedButton, FocusClock, NoGoList, StayClear } from "@/components/app/focus";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/client/api";
import { useChallenges, useFocus, useMe, useTodos } from "@/lib/client/hooks";
import { haptic } from "@/lib/client/native";
import { dateKey, useNow } from "@/lib/client/plan";
import { plural } from "@/lib/format";
import type { FocusResult, FocusSessionView, FocusView, NoGoView } from "@/lib/types";

const LENGTHS = [15, 25, 45, 60, 90];
const DEFAULT_LENGTH = 25;
const MIN_LENGTH = 5;
const MAX_LENGTH = 240;

const hours = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`);

function Setup({ noGo, timezone, onStarted }: { noGo: NoGoView[]; timezone: string; onStarted: () => void }) {
  const params = useSearchParams();
  const { data: plan } = useTodos();
  const { data: goals } = useChallenges();
  const now = useNow();
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState<string | null>(params.get("todo"));
  const [length, setLength] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const today = dateKey(now, timezone);
  const todos = (plan?.todos ?? []).filter((t) => t.status === "open" && dateKey(Date.parse(t.scheduledAt), timezone) <= today);
  const todo = todos.find((t) => t.id === picked);
  const tasks = (goals?.live ?? [])
    .filter((c) => c.status === "active")
    .flatMap((c) => (c.today?.tasks ?? []).filter((t) => t.kind === "task" && (t.status === "upcoming" || t.status === "overdue")).map((t) => t.title));
  const minutes = length ?? (todo ? Math.min(MAX_LENGTH, Math.max(MIN_LENGTH, todo.durationMinutes)) : DEFAULT_LENGTH);
  const fits = minutes >= MIN_LENGTH && minutes <= MAX_LENGTH;

  const start = async () => {
    setBusy(true);
    try {
      await api<FocusView>("/api/focus", { body: { minutes, ...(todo ? { todoId: todo.id } : { title }) } });
      void haptic("success");
      onStarted();
      await refreshDay();
    } catch (error) {
      toast.error(errorMessage(error));
      setBusy(false);
    }
  };
  const chip = (key: string, label: string, on: boolean, pick: () => void) => (
    <button
      key={key}
      type="button"
      aria-pressed={on}
      onClick={pick}
      className={cn("min-h-11 max-w-full truncate rounded-full px-4 text-sm font-medium ring-1", on ? "bg-primary text-primary-foreground ring-primary" : "bg-muted ring-border hover:ring-primary/40")}
    >
      {label}
    </button>
  );

  return (
    <form
      className="space-y-5 rounded-2xl bg-card p-4 ring-1 ring-border"
      onSubmit={(e) => {
        e.preventDefault();
        if (fits && !busy) void start();
      }}
    >
      <div className="space-y-2">
        <label htmlFor="focus-title" className="text-sm font-medium">
          What are you working on?
        </label>
        <Input
          id="focus-title"
          value={todo ? todo.title : title}
          onChange={(e) => {
            setPicked(null);
            setTitle(e.target.value.slice(0, 120));
          }}
          placeholder="Study for the exam"
          className="h-11"
        />
        {todos.length + tasks.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {tasks.slice(0, 3).map((t) =>
              chip(`goal-${t}`, t, !todo && title === t, () => {
                setPicked(null);
                setTitle(t);
              }),
            )}
            {todos.slice(0, 5).map((t) => chip(t.id, t.title, t.id === picked, () => setPicked(t.id)))}
          </div>
        )}
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">For how long?</legend>
        <div className="flex flex-wrap items-center gap-2">
          {LENGTHS.map((m) => chip(String(m), `${m} min`, minutes === m, () => setLength(m)))}
          <Input
            type="number"
            inputMode="numeric"
            min={MIN_LENGTH}
            max={MAX_LENGTH}
            aria-label="Minutes"
            className="h-11 w-24"
            value={minutes || ""}
            onChange={(e) => setLength(Math.min(999, Math.max(0, Math.round(Number(e.target.value)) || 0)))}
          />
        </div>
        {!fits && <p className="mt-2 text-sm text-danger">Between {MIN_LENGTH} and {MAX_LENGTH} minutes.</p>}
      </fieldset>
      {noGo.some((n) => n.active) && (
        <div className="space-y-2.5 rounded-xl bg-danger/10 p-3 ring-1 ring-danger/30">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <ShieldAlert className="size-4 text-danger" /> Before you start, put these away
          </p>
          <StayClear noGo={noGo} timezone={timezone} />
        </div>
      )}
      <Button type="submit" size="xl" className="w-full" disabled={busy || !fits}>
        {busy ? <Loader2 className="animate-spin" /> : <Play />} Start
      </Button>
    </form>
  );
}

function Running({ session, noGo, onFinished }: { session: FocusSessionView; noGo: NoGoView[]; onFinished: (result: FocusResult) => void }) {
  const [busy, setBusy] = useState(false);
  const finish = async (done: boolean) => {
    setBusy(true);
    try {
      onFinished(await api<FocusResult>("/api/focus/finish", { body: { id: session.id, done } }));
      void haptic("success");
    } catch (error) {
      toast.error(errorMessage(error));
    }
    await refreshDay();
    setBusy(false);
  };
  return (
    <section className="space-y-5 rounded-3xl bg-card p-6 text-center ring-1 ring-primary/40" aria-label="Focus time">
      <p className="text-lg font-semibold text-balance break-words">{session.title}</p>
      <FocusClock session={session} className="block font-mono text-7xl font-bold text-primary tabular" />
      <p className="text-sm text-muted-foreground">
        {session.slips.length === 0 ? "Nothing has pulled you away. Keep going." : `Pulled away ${plural(session.slips.length, "time")}: ${[...new Set(session.slips.map((s) => s.label))].join(", ")}`}
      </p>
      <DistractedButton noGo={noGo} className="w-full" />
      {session.todoId ? (
        <div className="grid grid-cols-2 gap-2">
          <Button className="h-12" disabled={busy} onClick={() => finish(true)}>
            <Check /> Finished it
          </Button>
          <Button variant="secondary" className="h-12" disabled={busy} onClick={() => finish(false)}>
            <Square /> Stop for now
          </Button>
        </div>
      ) : (
        <Button className="h-12 w-full" disabled={busy} onClick={() => finish(false)}>
          <Check /> I&apos;m done
        </Button>
      )}
    </section>
  );
}

export function FocusScreen() {
  const { data: me } = useMe();
  const { data, error, mutate } = useFocus();
  const [result, setResult] = useState<FocusResult | null>(null);
  return (
    <div className="space-y-6">
      <PageHeader title="Focus time" subtitle="Work on one thing. Say so when something pulls you away." />
      {!data && !error && <Skeleton className="h-80 w-full rounded-2xl" />}
      {!data && error && (
        <p className="flex items-center justify-between gap-3 text-sm text-danger">
          {errorMessage(error)}
          <Button size="sm" variant="secondary" onClick={() => mutate()}>
            <RefreshCw /> Retry
          </Button>
        </p>
      )}
      {data && me && (
        <div className="space-y-6 lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
          <div className="space-y-6">
          {result && !data.session && (
            <section className="space-y-3 rounded-2xl bg-primary/10 p-4 ring-1 ring-primary/25" role="status" data-testid="focus-result">
              <div className="grid grid-cols-3 gap-2">
                <Stat label="Focused" value={hours(result.minutes)} accent />
                <Stat label="Lost" value={hours(result.lost)} />
                <Stat label="Pulled away" value={`${result.slips}×`} />
              </div>
              <p className="text-sm">{result.feedback}</p>
            </section>
          )}
          {data.session ? (
            <Running session={data.session} noGo={data.noGo} onFinished={setResult} />
          ) : (
            <Setup noGo={data.noGo} timezone={me.user.timezone} onStarted={() => setResult(null)} />
          )}
          {data.week.sessions > 0 && !data.session && (
            <p className="text-center text-sm text-muted-foreground">
              Last 7 days: {hours(data.week.minutes)} focused in {plural(data.week.sessions, "block")}
              {data.week.lost > 0 ? `, ${hours(data.week.lost)} lost` : ""}.
            </p>
          )}
          </div>
          <NoGoList />
        </div>
      )}
    </div>
  );
}
