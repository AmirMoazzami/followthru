"use client";

import { useChallenges, useMe, useTodos } from "@/lib/client/hooks";
import { clockLabel, dayProgress, useNow } from "@/lib/client/plan";
import { formatCountdown } from "@/lib/format";

const RADIUS = 26;
const LENGTH = 2 * Math.PI * RADIUS;

/** How much of today is done, and how long until the next thing. */
export function DayCounter() {
  const { data: me } = useMe();
  const { data: plan } = useTodos();
  const { data: bets } = useChallenges();
  const now = useNow();
  const timezone = me?.user.timezone ?? "UTC";
  const { total, done, next } = dayProgress(plan?.todos ?? [], bets?.live ?? [], timezone, now);
  const left = total - done;
  return (
    <section className="flex items-center gap-4 rounded-2xl bg-card p-4 ring-1 ring-border" aria-label="Today's progress" data-testid="day-counter">
      <div className="relative size-16 shrink-0">
        <svg viewBox="0 0 64 64" className="size-16 -rotate-90" aria-hidden="true">
          <circle cx="32" cy="32" r={RADIUS} fill="none" strokeWidth="6" className="stroke-muted" />
          {done > 0 && (
            <circle
              cx="32"
              cy="32"
              r={RADIUS}
              fill="none"
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={`${(LENGTH * done) / total} ${LENGTH}`}
              className="stroke-primary transition-[stroke-dasharray]"
            />
          )}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular">
          {done}/{total}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {total === 0 ? "Nothing planned yet" : left === 0 ? "All done for today" : `${left} left today`}
        </p>
        <p className="truncate text-sm text-muted-foreground">
          {next ? `Next: ${next.title}, ${clockLabel(next.at, timezone)}` : total === 0 ? "Add what you need to do today." : left === 0 ? "Nice work." : "Nothing else is scheduled ahead."}
        </p>
      </div>
      {next && (
        <p className="shrink-0 font-mono text-lg font-semibold text-primary tabular" aria-label="Time until next">
          {formatCountdown(next.at - now)}
        </p>
      )}
    </section>
  );
}
