"use client";

import Link from "next/link";
import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { mutate } from "swr";
import { SectionTitle } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/client/api";
import { useConfig, useMe } from "@/lib/client/hooks";
import type { CoachProvider } from "@/lib/types";

type AiProvider = Exclude<CoachProvider, "builtin">;

/** Who gets the text and what they do with it. The promise has to match the company's terms for paid use. */
const AI: Record<AiProvider, { name: string; company: string; promise?: string }> = {
  gemini: {
    name: "Google Gemini",
    company: "Google",
    // https://ai.google.dev/gemini-api/terms#data-use-paid
    promise: "Google doesn't use it to improve its products. It keeps a copy for a limited time to check for misuse.",
  },
  aws: { name: "Claude on Amazon Web Services", company: "Amazon" },
  openai: { name: "OpenAI's ChatGPT models", company: "OpenAI" },
  anthropic: { name: "Anthropic's Claude", company: "Anthropic" },
};

const SENT = [
  "Your first name, goals and deposit amounts",
  "Your plan, focus time and no-go list",
  "Your journal, mood and notes",
  "What you write or say to the coach and planner",
];

async function choose(aiChoice: AiProvider | "none") {
  await api("/api/me", { method: "PATCH", body: { aiChoice } });
  await Promise.all([mutate("/api/me"), mutate("/api/coach")]);
}

function useAi() {
  const { data: me } = useMe();
  const { data: config } = useConfig();
  const provider = config && config.coachProvider !== "builtin" ? config.coachProvider : null;
  return { state: me?.user.ai, provider };
}

/** Asked once, before anything is sent. It has no way out but an answer, and both answers are fine. */
export function AiPermission() {
  const { state, provider } = useAi();
  return provider && <AiDialog provider={provider} open={state === "ask"} />;
}

function AiDialog({ provider, open, onClose }: { provider: AiProvider; open: boolean; onClose?: () => void }) {
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const ai = AI[provider];

  const answer = async (yes: boolean) => {
    setBusy(yes ? "yes" : "no");
    try {
      await choose(yes ? provider : "none");
      onClose?.();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose?.()}>
      <DialogContent
        showCloseButton={Boolean(onClose)}
        className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto p-5 sm:max-w-md"
        // Focus the text, not "Allow", so a stray Enter can't say yes.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
        onInteractOutside={(e) => !onClose && e.preventDefault()}
        onEscapeKeyDown={(e) => !onClose && e.preventDefault()}
      >
        <div className="space-y-2">
          <Sparkles className="size-6 text-primary" aria-hidden />
          <DialogTitle className="text-xl leading-snug font-semibold">Can {ai.company}&apos;s AI read what you write here?</DialogTitle>
          <DialogDescription className="leading-relaxed">
            The coach and planner work best with {ai.name}. If you allow it, we send {ai.company}:
          </DialogDescription>
        </div>
        <ul className="list-disc space-y-1.5 pl-5 marker:text-primary">
          {SENT.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <div className="space-y-2 leading-relaxed text-muted-foreground">
          <p>
            {ai.promise} Your email address and card details are not sent.
          </p>
          <p>If you say no, everything still works. The coach and planner give simpler answers, and none of this goes to {ai.company}&apos;s AI.</p>
        </div>
        <div className="space-y-2">
          <Button size="xl" className="w-full" disabled={busy !== null} onClick={() => answer(true)}>
            {busy === "yes" && <Loader2 className="animate-spin" />} Allow
          </Button>
          <Button size="xl" variant="secondary" className="w-full" disabled={busy !== null} onClick={() => answer(false)}>
            {busy === "no" && <Loader2 className="animate-spin" />} Don&apos;t allow
          </Button>
        </div>
        <p className="text-center text-xs text-muted-foreground">
          Only allow this if you&apos;re 18 or older. Change it anytime in Settings.{" "}
          <Link href="/privacy" className="underline">
            Privacy
          </Link>
        </p>
      </DialogContent>
    </Dialog>
  );
}

/** Turning it on shows the same screen again, so nobody says yes without seeing what is sent. */
export function AiSettings() {
  const { state, provider } = useAi();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!provider || !state || state === "unavailable") return null;

  const turnOff = async () => {
    setBusy(true);
    try {
      await choose("none");
      toast(`${AI[provider].company}'s AI is off`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <SectionTitle>AI coach</SectionTitle>
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-card p-4 ring-1 ring-border">
        <div>
          <p className="text-sm font-medium">Use {AI[provider].name}</p>
          <p className="text-xs text-muted-foreground">
            {state === "on"
              ? `Your goals, plan, journal, notes and chat are sent to ${AI[provider].company} so the coach can answer.`
              : `Off. The coach gives simpler answers and nothing you write goes to ${AI[provider].company}'s AI.`}
          </p>
        </div>
        <Switch
          checked={state === "on"}
          disabled={busy}
          aria-label={`Use ${AI[provider].name}`}
          onCheckedChange={(on) => (on ? setAsking(true) : void turnOff())}
        />
      </div>
      <AiDialog provider={provider} open={asking} onClose={() => setAsking(false)} />
    </section>
  );
}

/** For the coach screen, when someone said no and wonders why the answers are short. */
export function TurnOnAi() {
  const { state, provider } = useAi();
  const [asking, setAsking] = useState(false);
  if (!provider || state !== "off") return null;
  return (
    <>
      <button type="button" className="text-sm font-medium text-primary underline-offset-4 hover:underline" onClick={() => setAsking(true)}>
        Turn on the AI coach
      </button>
      <AiDialog provider={provider} open={asking} onClose={() => setAsking(false)} />
    </>
  );
}
