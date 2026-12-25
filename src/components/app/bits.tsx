import type { ReactNode } from "react";
import { Heart, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import { formatMoney } from "@/lib/format";
import type { ChallengeView } from "@/lib/types";

export function Lifelines({ left, total }: { left: number; total: number }) {
  if (total === 0) return <span className="text-sm font-semibold text-danger">Hardcore</span>;
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${left} of ${total} lifelines left`}>
      {Array.from({ length: total }, (_, i) => (
        <Heart
          key={i}
          className={cn("size-4", i < left ? "fill-danger text-danger" : "text-muted-foreground/50")}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

/** The warning before money goes. Nothing while a missed day is still free. */
export function NextMiss({ challenge: c }: { challenge: ChallengeView }) {
  if (c.status !== "active" || c.nextMissCents === 0) return null;
  const last = c.nextMissCents >= c.atStakeCents;
  return (
    <p className="flex items-start gap-2 rounded-xl bg-warning/10 px-3 py-2.5 text-sm ring-1 ring-warning/30">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
      <span>{last ? `Miss one more day and the last ${formatMoney(c.atStakeCents)} is gone.` : `Your next missed day takes ${formatMoney(c.nextMissCents)}. It doesn't come back.`}</span>
    </p>
  );
}

export function Stat({
  label,
  value,
  accent,
  className,
}: {
  label: string;
  value: ReactNode;
  accent?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("rounded-xl bg-muted/50 px-3 py-2.5", className)}>
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className={cn("mt-0.5 text-lg font-semibold tabular", accent && "text-primary")}>{value}</div>
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{children}</h2>
      {action}
    </div>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function formatInZone(iso: string, timezone: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: timezone }).format(new Date(iso));
}
