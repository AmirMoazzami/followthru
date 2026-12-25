"use client";

import { useEffect, useState } from "react";
import { Download, Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { DayOneQuote } from "@/components/app/score";
import { errorMessage } from "@/lib/client/api";
import { useProfile } from "@/lib/client/hooks";
import { isNative } from "@/lib/client/native";
import { savePicture, sharePicture } from "@/lib/client/share";
import { CARD_HEIGHT, CARD_WIDTH, drawWinCard } from "@/lib/client/win-card";
import { hasPerk, isWin, rankFor, themeById } from "@/lib/reputation";
import type { ChallengeView, ProfileView, WinView } from "@/lib/types";

const FILE_NAME = "i-told-you-so.png";

type Win = Pick<WinView, "id" | "title" | "why" | "days" | "onTime" | "due" | "startedOn" | "practice">;

function draw(win: Win, profile: ProfileView): Promise<Blob> {
  // A practice score has no place on a card about a real goal, or the other way round.
  const same = win.practice === profile.practice;
  return drawWinCard({
    quote: win.why || win.title,
    title: win.title,
    days: win.days,
    onTime: win.onTime,
    due: win.due,
    signedOn: new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${win.startedOn}T12:00:00Z`)),
    practice: win.practice,
    score: same ? { won: profile.score.won, lost: profile.score.lost, rank: rankFor(profile.score).name } : null,
    accent: themeById(profile.theme).color,
    ink: themeById(profile.theme).ink,
    gold: same && hasPerk(profile.score, "gold"),
  });
}

export function ShareWinButton({ win, className, variant = "secondary" }: { win: Win; className?: string; variant?: "default" | "secondary" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} className={className} onClick={() => setOpen(true)}>
        <Share2 /> Share the card
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 sm:max-w-md">
          <DialogTitle className="text-lg font-semibold">Your &ldquo;I told you so&rdquo; card</DialogTitle>
          <DialogDescription>Your reason from day 1 is on it. Your deposit isn&apos;t.</DialogDescription>
          {open && <Picture win={win} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Picture({ win }: { win: Win }) {
  const { data: profile, error } = useProfile();
  const [picture, setPicture] = useState<{ blob: Blob; url: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!profile) return;
    let url: string | null = null;
    let gone = false;
    draw(win, profile)
      .then((blob) => {
        if (gone) return;
        url = URL.createObjectURL(blob);
        setPicture({ blob, url });
      })
      .catch((e: unknown) => {
        if (!gone) setFailed(errorMessage(e));
      });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [win, profile]);

  const share = async () => {
    if (!picture) return;
    setBusy(true);
    try {
      const result = await sharePicture(picture.blob, FILE_NAME);
      if (result === "saved") toast.success("Picture saved");
      if (result === "unavailable") toast("Update the app to share pictures from this phone.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const problem = failed ?? (error && !profile ? errorMessage(error) : null);
  if (problem) return <p role="alert" className="text-sm text-danger">{problem}</p>;
  return (
    <div className="space-y-4">
      {picture ? (
        // eslint-disable-next-line @next/next/no-img-element -- made on this device, there is nothing to optimize
        <img
          src={picture.url}
          width={CARD_WIDTH}
          height={CARD_HEIGHT}
          alt={`I told you so. “${win.why || win.title}” You, day 1. ${win.title}, ${win.days} days done.`}
          className="mx-auto h-auto max-h-[58dvh] w-auto max-w-full rounded-2xl ring-1 ring-border"
          data-testid="win-card"
        />
      ) : (
        <Skeleton className="mx-auto aspect-[4/5] max-h-[58dvh] w-full rounded-2xl" />
      )}
      <div className="flex gap-2">
        <Button className="h-11 flex-1" disabled={!picture || busy} onClick={share}>
          {busy ? <Loader2 className="animate-spin" /> : <Share2 />} Share
        </Button>
        {!isNative() && (
          <Button variant="secondary" className="h-11 flex-1" disabled={!picture} onClick={() => picture && savePicture(picture.blob, FILE_NAME)}>
            <Download /> Save picture
          </Button>
        )}
      </div>
    </div>
  );
}

/** On a finished goal: the reason from day 1, and the card to go with it. */
export function ToldYouSo({ challenge: c }: { challenge: ChallengeView }) {
  const { doneCount, lateCount, missedCount } = c.stats;
  const due = doneCount + lateCount + missedCount;
  if (!isWin(c.status, doneCount + lateCount, due)) return null;
  const win: Win = { id: c.id, title: c.title, why: c.why, days: c.days, onTime: doneCount, due, startedOn: c.startDate, practice: c.demo };
  return (
    <section className="space-y-4 rounded-3xl bg-gradient-to-br from-primary/20 via-card to-card p-5 ring-1 ring-primary/25" aria-labelledby="told-you-so">
      <h2 id="told-you-so" className="text-2xl font-semibold tracking-tight text-primary">I told you so.</h2>
      <DayOneQuote why={c.why} title={c.title} />
      <ShareWinButton win={win} variant="default" className="h-11" />
    </section>
  );
}
