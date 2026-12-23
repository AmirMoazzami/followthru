"use client";

import Link from "next/link";
import { useState } from "react";
import { Flag, Loader2, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/client/api";
import { haptic } from "@/lib/client/native";
import { PLATFORM_FEE_PERCENT } from "@/lib/catalog";
import { formatMoney } from "@/lib/format";
import type { ChallengeView } from "@/lib/types";

export function QuitDialog({
  challenge,
  open,
  onOpenChange,
  onQuit,
}: {
  challenge: ChallengeView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onQuit: (c: ChallengeView) => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const platform = Math.round((challenge.atStakeCents * PLATFORM_FEE_PERCENT) / 100);
  const charity = challenge.atStakeCents - platform;

  const close = (value: boolean) => {
    onOpenChange(value);
    if (!value) {
      setStep(1);
      setTyped("");
    }
  };

  const quit = async () => {
    setBusy(true);
    try {
      const res = await api<{ challenge: ChallengeView }>(`/api/challenges/${challenge.id}/quit`, {
        body: { confirm: typed },
      });
      void haptic("warning");
      toast(`You quit "${challenge.title}"`, {
        description: `${formatMoney(charity)} is going to ${challenge.charity.name}.`,
      });
      close(false);
      onQuit(res.challenge);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        {step === 1 ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-xl">Quit this goal?</DialogTitle>
              <DialogDescription className="text-base">
                You&apos;ll forfeit <strong className="text-foreground">{formatMoney(challenge.atStakeCents)}</strong> right
                now: {formatMoney(charity)} goes to {challenge.charity.name} and {formatMoney(platform)} to FollowThru. This
                can&apos;t be undone.
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
              You&apos;re on day {challenge.dayNumber} of {challenge.days}. Most people who want to quit just need a smaller
              next step.
            </div>
            <DialogFooter className="flex-col gap-2 sm:flex-col">
              <Button size="xl" onClick={() => close(false)}>
                Keep going
              </Button>
              <Button asChild variant="secondary" className="h-11">
                <Link href="/coach?prompt=quit">
                  <MessageCircle /> Talk to my coach first
                </Link>
              </Button>
              <Button variant="destructive" className="h-11" onClick={() => setStep(2)}>
                <Flag /> I still want to quit
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-xl">Are you sure?</DialogTitle>
              <DialogDescription>
                Type <strong className="text-foreground">QUIT</strong> to donate your remaining{" "}
                {formatMoney(challenge.atStakeCents)} and end the goal.
              </DialogDescription>
            </DialogHeader>
            <Input
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="QUIT"
              aria-label="Type QUIT to confirm"
              className="h-12 text-center text-lg font-semibold tracking-widest uppercase"
            />
            <DialogFooter className="flex-col gap-2 sm:flex-col">
              <Button
                variant="destructive"
                size="xl"
                disabled={typed.trim().toUpperCase() !== "QUIT" || busy}
                onClick={quit}
              >
                {busy && <Loader2 className="animate-spin" />}
                Quit and donate {formatMoney(challenge.atStakeCents)}
              </Button>
              <Button variant="ghost" className="h-11" onClick={() => close(false)}>
                Never mind, I&apos;m staying in
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
