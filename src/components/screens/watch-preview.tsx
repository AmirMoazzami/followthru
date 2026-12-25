"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/client/api";
import { useChallenges } from "@/lib/client/hooks";
import { haptic } from "@/lib/client/native";
import { formatMoney } from "@/lib/format";
import type { ChallengeView, TodayTaskView } from "@/lib/types";
import { Countdown } from "@/components/app/countdown";

/** The same bet, drawn the way it looks on a wrist: one screen, one tap to check in. */
export function WatchPreview() {
  const router = useRouter();
  const { data, mutate } = useChallenges();
  const [busy, setBusy] = useState<string | null>(null);
  const live = (data?.live ?? []).filter((c) => c.status === "active");
  const [index, setIndex] = useState(0);
  const challenge = live[Math.min(index, Math.max(live.length - 1, 0))];

  const checkIn = async (c: ChallengeView, task: TodayTaskView) => {
    if (task.kind === "coach") {
      router.push("/coach?checkin=1");
      return;
    }
    setBusy(task.id);
    try {
      const res = await api<{ result: { message: string }; challenge: ChallengeView }>(`/api/challenges/${c.id}/checkin`, {
        body: { taskId: task.id },
      });
      void haptic("success");
      toast.success(res.result.message);
      void mutate();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col items-center">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">On your wrist</h1>
      <p className="mb-6 text-center text-sm text-muted-foreground">
        The Apple Watch and Wear OS apps show this. Pair one from{" "}
        <Link href="/settings" className="text-foreground underline">Settings</Link>.
      </p>

      <div className="dark rounded-full bg-zinc-800 p-3 text-foreground shadow-[0_30px_80px_rgb(20_24_16/0.35)] ring-1 ring-white/10">
        <div className="flex size-80 flex-col overflow-hidden rounded-full bg-[#0a0a0b] p-8 sm:size-96 sm:p-10">
          {!data && (
            <div className="flex flex-1 items-center justify-center">
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
            </div>
          )}
          {data && !challenge && (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <p className="text-lg font-semibold">No active goal</p>
              <Link href="/new" className="mt-3 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
                Start a goal
              </Link>
            </div>
          )}
          {challenge && (
            <>
              <button type="button" className="text-left" onClick={() => setIndex((i) => (i + 1) % live.length)}>
                <p className="truncate text-xs font-medium tracking-wide text-[#9a9aa2] uppercase">
                  Day {challenge.dayNumber}/{challenge.days}
                  {live.length > 1 && " · tap for next"}
                </p>
                <p className="truncate text-lg font-semibold">{challenge.title}</p>
                <p className="font-mono text-3xl font-semibold text-primary tabular">{formatMoney(challenge.atStakeCents)}</p>
              </button>
              {challenge.nextDeadline && (
                <p className="mt-1 text-xs text-[#9a9aa2]">
                  Next in{" "}
                  <Countdown target={challenge.nextDeadline.dueAt} offsetMinutes={challenge.clockOffsetMinutes} className="text-[#f5f5f5]" />
                </p>
              )}
              <ul className="mt-3 flex-1 space-y-1.5 overflow-y-auto">
                {(challenge.today?.tasks ?? []).map((task) => (
                  <li key={task.id}>
                    <button
                      type="button"
                      disabled={!task.canCheckIn || busy === task.id}
                      onClick={() => checkIn(challenge, task)}
                      className="flex w-full items-center justify-between gap-2 rounded-2xl bg-[#1a1a1e] px-3 py-2 text-left disabled:opacity-70"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{task.title}</span>
                        <span className="block text-[11px] text-[#9a9aa2]">
                          {task.status === "upcoming" ? `Due ${task.dueLabel}` : task.status}
                        </span>
                      </span>
                      {task.canCheckIn && (
                        <span className="shrink-0 rounded-full bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground">
                          {busy === task.id ? "…" : task.kind === "coach" ? "Coach" : "Done"}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
                {(challenge.today?.tasks.length ?? 0) === 0 && (
                  <li className="pt-4 text-center text-sm text-[#9a9aa2]">Nothing due right now.</li>
                )}
              </ul>
            </>
          )}
        </div>
      </div>
      <p className="mt-6 max-w-xs text-center text-xs text-muted-foreground">
        Checking in here counts. The native watch apps talk to the same account once paired.
      </p>
    </div>
  );
}
