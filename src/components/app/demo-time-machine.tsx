"use client";

import { useState } from "react";
import { FastForward, FlaskConical, Loader2, SkipForward, TimerReset } from "lucide-react";
import { toast } from "sonner";
import { mutate } from "swr";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/client/api";
import { formatMoney } from "@/lib/format";
import type { ChallengeView } from "@/lib/types";
import { formatInZone } from "./bits";

type Jump = "next_deadline" | "next_day" | "end";

function describeChange(before: ChallengeView, after: ChallengeView): string {
  if (after.status === "completed") return `Goal complete: ${formatMoney(after.refundedCents)} refunded.`;
  if (after.status === "failed") return `Goal missed: the rest went to ${after.charity.name}.`;
  const lost = after.forfeitedCents - before.forfeitedCents;
  const strikes = after.strikes - before.strikes;
  const parts = [];
  if (lost > 0) parts.push(`${formatMoney(lost)} late penalty`);
  if (strikes > 0) parts.push(`${strikes} strike${strikes > 1 ? "s" : ""}`);
  return parts.length ? `${parts.join(" and ")}. Check your inbox.` : "Nothing was due in between.";
}

/** Demo-only: moves this bet's clock forward so penalties, strikes and payouts can be tried right away. */
export function DemoTimeMachine({ challenge, onChanged }: { challenge: ChallengeView; onChanged: (c: ChallengeView) => void }) {
  const [busy, setBusy] = useState<Jump | null>(null);

  const jump = async (to: Jump) => {
    setBusy(to);
    try {
      const res = await api<{ challenge: ChallengeView }>("/api/demo/time-travel", {
        body: { challengeId: challenge.id, to },
      });
      toast(describeChange(challenge, res.challenge));
      onChanged(res.challenge);
      void mutate("/api/notifications");
      void mutate("/api/me");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const clock = formatInZone(challenge.effectiveNow, challenge.timezone, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });

  return (
    <div className="rounded-xl border border-dashed border-border p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <FlaskConical className="size-3.5 text-primary" />
        Demo time machine
        {challenge.clockOffsetMinutes > 0 && <span className="text-foreground">· goal clock {clock}</span>}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => jump("next_deadline")}>
          {busy === "next_deadline" ? <Loader2 className="animate-spin" /> : <SkipForward />}
          Skip past next deadline
        </Button>
        <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => jump("next_day")}>
          {busy === "next_day" ? <Loader2 className="animate-spin" /> : <FastForward />}
          Jump to tomorrow
        </Button>
        <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => jump("end")}>
          {busy === "end" ? <Loader2 className="animate-spin" /> : <TimerReset />}
          Jump to the end
        </Button>
      </div>
    </div>
  );
}
