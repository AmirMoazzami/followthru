"use client";

import Link from "next/link";
import { ChevronRight, Sparkles } from "lucide-react";
import { useAffirmations } from "@/lib/client/affirmations";

/** Today's way in to the counter: the first affirmation that still has some to go. */
export function AffirmationCard() {
  const { affirmations } = useAffirmations();
  if (!affirmations) return null;
  const next = affirmations.find((a) => a.today < Math.max(1, a.dailyGoal)) ?? affirmations[0];
  return (
    <Link href="/affirmations" className="flex items-center gap-3 rounded-2xl bg-card p-4 ring-1 ring-border hover:ring-primary/40">
      <Sparkles className="size-5 shrink-0 text-primary" />
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium text-muted-foreground">Affirmations</span>
        <span className="block truncate font-semibold">{next ? next.body : "Write one and count every time you say it"}</span>
      </span>
      {next && <span className="text-lg font-semibold text-primary tabular">{next.dailyGoal > 0 ? `${next.today}/${next.dailyGoal}` : next.today}</span>}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
