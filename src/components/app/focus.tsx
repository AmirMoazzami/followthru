"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Ban, Loader2, Pencil, Plus, ShieldAlert, Timer, Trash2, Undo2, Zap } from "lucide-react";
import { toast } from "sonner";
import { mutate } from "swr";
import { SectionTitle } from "@/components/app/bits";
import { MicButton } from "@/components/app/mic-button";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/client/api";
import { useFocus, useMe } from "@/lib/client/hooks";
import { haptic } from "@/lib/client/native";
import { timeKey, useNow } from "@/lib/client/plan";
import { COMMON_DISTRACTIONS, likelyAt, saidDistractions } from "@/lib/distractions";
import { plural } from "@/lib/format";
import type { FocusSessionView, NoGoView } from "@/lib/types";

const MINUTES_LOST = [2, 5, 10, 15, 30, 60];
const CHIP = "min-h-11 rounded-full bg-muted px-4 text-sm font-medium ring-1 ring-border hover:ring-primary/40 disabled:opacity-50";
const TIP = "Example: phone in another room";

/** The list, the block, and what the plan and coach say about them. */
export const refreshFocus = () => mutate("/api/focus");

export function noGoFacts(n: NoGoView): string {
  if (n.times === 0) return n.active ? "On your list. No slips in 30 days." : "No slips in 30 days, so I stopped warning you.";
  return [
    `${plural(n.times, "time")} in 30 days`,
    ...(n.minutesLost > 0 ? [`${n.minutesLost} min lost`] : []),
    ...(n.usually ? [`mostly ${n.usually}`] : []),
  ].join(" · ");
}

/** Minutes and seconds left, or how far over. */
export function FocusClock({ session, className }: { session: FocusSessionView; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const left = Math.round((Date.parse(session.endsAt) - now) / 1000);
  const s = Math.abs(left);
  const clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  return (
    <span className={className} role="timer" aria-label={left >= 0 ? "Time left" : "Over time"} data-testid="focus-clock">
      {left >= 0 ? clock : `+${clock}`}
    </span>
  );
}

/** One tap says what it was. How long it took can follow, or not. */
export function DistractedButton({ noGo, className }: { noGo: NoGoView[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [logged, setLogged] = useState<{ id: string; label: string; minutes: number } | null>(null);
  const mine = noGo.map((n) => n.label);
  const chips = [...mine.slice(0, 8), ...COMMON_DISTRACTIONS.filter((c) => !mine.includes(c))].slice(0, 12);
  const plan = logged && noGo.find((n) => n.label === logged.label)?.instead;

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      await refreshFocus();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const log = (what: string, minutes = 0) =>
    run(async () => {
      const saved = await api<{ id: string; label: string }>("/api/focus/slips", { body: { what: what.slice(0, 60), minutes } });
      void haptic("light");
      setLogged({ ...saved, minutes });
      setText("");
    });
  const lasted = (minutes: number) =>
    run(async () => {
      await api(`/api/focus/slips/${logged!.id}`, { method: "PATCH", body: { minutes } });
      setLogged({ ...logged!, minutes });
    });
  const undo = () =>
    run(async () => {
      await api(`/api/focus/slips/${logged!.id}`, { method: "DELETE" });
      setLogged(null);
    });

  return (
    <>
      <Button
        size="xl"
        variant="secondary"
        className={className}
        onClick={() => {
          setLogged(null);
          setOpen(true);
        }}
      >
        <Zap /> I got distracted
      </Button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-md overflow-y-auto pb-safe">
            <DrawerHeader>
              <DrawerTitle className="text-xl font-semibold">{logged ? `${logged.label}. Noted.` : "What got you?"}</DrawerTitle>
              <DrawerDescription>
                {logged ? "It's on your no-go list. About how long did it take?" : "No judgment. Name it, and I'll warn you before it happens again."}
              </DrawerDescription>
            </DrawerHeader>
            {logged ? (
              <div className="space-y-4 px-4 pb-6">
                <div className="flex flex-wrap gap-2">
                  {MINUTES_LOST.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`${CHIP} aria-pressed:bg-primary aria-pressed:text-primary-foreground`}
                      aria-pressed={logged.minutes === m}
                      disabled={busy}
                      onClick={() => void lasted(m)}
                    >
                      {m} min
                    </button>
                  ))}
                </div>
                {plan && (
                  <p className="rounded-xl bg-primary/10 px-3 py-2.5 text-sm ring-1 ring-primary/25">
                    <span className="font-medium">Your plan for it:</span> {plan}
                  </p>
                )}
                <Button size="xl" className="w-full" onClick={() => setOpen(false)}>
                  Back to it
                </Button>
                <Button variant="ghost" className="h-10 w-full" disabled={busy} onClick={undo}>
                  <Undo2 /> Undo
                </Button>
              </div>
            ) : (
              <form
                className="space-y-4 px-4 pb-6"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (text.trim() !== "") void log(text);
                }}
              >
                <div className="flex flex-wrap gap-2">
                  {chips.map((label) => (
                    <button key={label} type="button" className={CHIP} disabled={busy} onClick={() => void log(label)}>
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Input value={text} onChange={(e) => setText(e.target.value.slice(0, 60))} placeholder="Something else" aria-label="What distracted you?" className="h-11" />
                  <MicButton
                    disabled={busy}
                    onText={(said) => {
                      const [heard] = saidDistractions(said);
                      if (heard) void log(heard.by, Math.round(heard.minutes ?? 0));
                      else setText(said.slice(0, 60));
                    }}
                  />
                  <Button type="submit" className="h-11 px-4" disabled={busy || text.trim() === ""}>
                    {busy ? <Loader2 className="animate-spin" /> : <Plus />} Add
                  </Button>
                </div>
              </form>
            )}
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}

/** The warning itself: what usually pulls them away, before it does. */
export function StayClear({ noGo, timezone }: { noGo: NoGoView[]; timezone: string }) {
  const now = useNow();
  const top = likelyAt(noGo, Number(timeKey(now, timezone).slice(0, 2))).slice(0, 3);
  if (top.length === 0) return null;
  return (
    <ul className="space-y-2" data-testid="stay-clear">
      {top.map((n) => (
        <li key={n.id} className="flex items-start gap-2.5 text-sm">
          <Ban className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />
          <span className="min-w-0 break-words">
            <span className="font-semibold">{n.label}</span> <span className="text-muted-foreground">{noGoFacts(n)}</span>
            {n.instead && <span className="block">{n.instead}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** On Today: the running block, or what to stay clear of and a way to start one. */
export function FocusCard() {
  const { data: me } = useMe();
  const { data } = useFocus();
  if (!me || !data) return null;
  const { session, noGo } = data;

  if (session) {
    return (
      <section className="rounded-2xl bg-card p-4 ring-1 ring-primary/40" aria-label="Focus time">
        <Link href="/focus" className="flex items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-xs font-medium text-primary">
              <Timer className="size-3.5" /> Focus time
            </span>
            <span className="block truncate text-lg font-semibold">{session.title}</span>
          </span>
          <FocusClock session={session} className="shrink-0 font-mono text-2xl font-semibold text-primary tabular" />
        </Link>
        <DistractedButton noGo={noGo} className="mt-3 w-full" />
      </section>
    );
  }

  const warn = noGo.some((n) => n.active);
  return (
    <section className={`rounded-2xl bg-card p-4 ring-1 ${warn ? "ring-danger/30" : "ring-border"}`} aria-label="Focus time">
      {warn ? (
        <>
          <p className="mb-2.5 flex items-center gap-2 font-semibold">
            <ShieldAlert className="size-5 text-danger" /> Stay clear of these today
          </p>
          <StayClear noGo={noGo} timezone={me.user.timezone} />
        </>
      ) : (
        <>
          <p className="font-semibold">Focus time</p>
          <p className="mt-0.5 text-sm text-muted-foreground">Set a time to study or work. Tell me when something pulls you away, and I&apos;ll warn you before it happens again.</p>
        </>
      )}
      <Button asChild size="xl" variant="secondary" className="mt-3 w-full">
        <Link href="/focus">
          <Timer /> Start focus time
        </Link>
      </Button>
    </section>
  );
}

function NoGoItem({ item }: { item: NoGoView }) {
  const [plan, setPlan] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (init: { method: string; body?: unknown }) => {
    setBusy(true);
    try {
      await api(`/api/focus/no-go/${item.id}`, init);
      setPlan(null);
      await refreshFocus();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="rounded-xl bg-card px-3 py-2.5 ring-1 ring-border" data-testid="no-go">
      <div className="flex items-start gap-3">
        <Ban className={`mt-0.5 size-4 shrink-0 ${item.active ? "text-danger" : "text-muted-foreground"}`} aria-hidden="true" />
        <div className="min-w-0 flex-1 text-sm break-words">
          <p className="font-semibold">{item.label}</p>
          <p className="text-muted-foreground">{noGoFacts(item)}</p>
          {item.instead && plan === null && <p className="mt-1">{item.instead}</p>}
        </div>
        {plan === null && (
          <Button size="icon" variant="ghost" className="size-9" disabled={busy} aria-label={`${item.instead ? "Change the plan" : "Make a plan"} for ${item.label}`} onClick={() => setPlan(item.instead)}>
            <Pencil />
          </Button>
        )}
        <Button
          size="icon"
          variant="ghost"
          className="size-9"
          disabled={busy}
          aria-label={`Take ${item.label} off the list`}
          onClick={() => {
            if (item.times === 0 || window.confirm(`Take ${item.label} off your list and forget the ${plural(item.times, "time")} it happened?`)) void run({ method: "DELETE" });
          }}
        >
          <Trash2 />
        </Button>
      </div>
      {plan !== null && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run({ method: "PATCH", body: { instead: plan } });
          }}
        >
          <Input autoFocus value={plan} onChange={(e) => setPlan(e.target.value.slice(0, 140))} placeholder={TIP} aria-label={`Your plan for ${item.label}`} className="h-10" />
          <Button type="submit" className="h-10 px-4" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Save
          </Button>
        </form>
      )}
    </li>
  );
}

/** Everything that pulls them off their goals, theirs to add to, plan for and clear. */
export function NoGoList() {
  const { data } = useFocus();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const add = async () => {
    setBusy(true);
    try {
      await api("/api/focus/no-go", { body: { what: text } });
      setText("");
      await refreshFocus();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="No-go list">
      <SectionTitle>Your no-go list</SectionTitle>
      {data.noGo.length === 0 && <p className="mb-3 text-sm text-muted-foreground">What pulls you off your goals lands here. Add what you already know, and I&apos;ll warn you about it.</p>}
      <ul className="space-y-2">{data.noGo.map((n) => <NoGoItem key={n.id} item={n} />)}</ul>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() !== "" && !busy) void add();
        }}
      >
        <Input value={text} onChange={(e) => setText(e.target.value.slice(0, 60))} placeholder="Add a don't, like late-night TV" aria-label="Add to your no-go list" className="h-11" />
        <Button type="submit" variant="secondary" className="h-11 px-4" disabled={busy || text.trim() === ""}>
          {busy ? <Loader2 className="animate-spin" /> : <Plus />} Add
        </Button>
      </form>
    </section>
  );
}
