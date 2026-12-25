"use client";

import { useState } from "react";
import { Loader2, Minus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { SectionTitle } from "@/components/app/bits";
import { MicButton } from "@/components/app/mic-button";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/client/api";
import { say } from "@/lib/client/drafts";
import { haptic } from "@/lib/client/native";
import { plural } from "@/lib/format";
import type { AffirmationView } from "@/lib/types";

const MAX_LENGTH = 200;
const GOALS = [0, 10, 25, 50, 100];
const IDEAS = ["I follow through on what I start.", "I am in charge of my time.", "Every day I get closer to my goal.", "I keep my promises to myself."];

export type AffirmationDraft = Pick<AffirmationView, "body" | "dailyGoal">;

/** Write or change one. `onSave` and `onDelete` may throw: the message is shown and nothing is lost. */
export function AffirmationEditor({ current, onSave, onDelete, onCancel, mic = true }: {
  current?: AffirmationView;
  onSave: (draft: AffirmationDraft) => Promise<void>;
  onDelete?: () => Promise<void>;
  onCancel?: () => void;
  mic?: boolean;
}) {
  const [body, setBody] = useState(current?.body ?? "");
  const [goal, setGoal] = useState(current?.dailyGoal ?? 0);
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(errorMessage(error));
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-4 rounded-2xl bg-card p-4 ring-1 ring-border"
      onSubmit={(e) => {
        e.preventDefault();
        if (body.trim() !== "" && !busy) void run(() => onSave({ body: body.trim(), dailyGoal: goal }));
      }}
    >
      <div className="flex items-end gap-2">
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value.slice(0, MAX_LENGTH))}
          placeholder="I am…"
          aria-label="Your affirmation"
          className="min-h-20"
        />
        {mic && <MicButton disabled={busy} onText={(said) => {
              const next = say(said)(body);
              if (next.length > MAX_LENGTH) toast("Affirmations are short, so only the beginning fits.");
              setBody(next.slice(0, MAX_LENGTH));
            }} />}
      </div>
      {!current && body === "" && (
        <div className="flex flex-wrap gap-2">
          {IDEAS.map((idea) => (
            <button key={idea} type="button" onClick={() => setBody(idea)} className="rounded-full bg-muted px-3 py-2 text-left text-xs ring-1 ring-border hover:ring-primary/40">
              {idea}
            </button>
          ))}
        </div>
      )}
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Times a day</legend>
        <div className="flex flex-wrap gap-2">
          {(GOALS.includes(goal) ? GOALS : [...GOALS, goal]).map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={goal === n}
              onClick={() => setGoal(n)}
              className={cn("rounded-full px-3.5 py-2 text-sm font-medium ring-1", goal === n ? "bg-primary text-primary-foreground ring-primary" : "bg-muted ring-border")}
            >
              {n === 0 ? "No goal" : n}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="flex justify-end gap-2">
        {current && onDelete && (
          <Button
            type="button"
            variant="destructive"
            className="mr-auto h-10"
            disabled={busy}
            onClick={() => {
              if (!window.confirm(`Delete this affirmation and its ${plural(current.total, "count")}?`)) return;
              void run(onDelete);
            }}
          >
            <Trash2 /> Delete
          </Button>
        )}
        {onCancel && (
          <Button type="button" variant="secondary" className="h-10" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" className="h-10 px-4" disabled={busy || body.trim() === ""}>
          {busy ? <Loader2 className="animate-spin" /> : null} Save
        </Button>
      </div>
    </form>
  );
}

/** One big button: every tap anywhere on it counts one. */
export function AffirmationCounter({ affirmation: a, onTap, onEdit }: { affirmation: AffirmationView; onTap: (delta: 1 | -1) => void; onEdit: () => void }) {
  const progress = a.dailyGoal > 0 ? Math.min(1, a.today / a.dailyGoal) : 0;
  const up = () => {
    onTap(1);
    const reached = a.today + 1 === a.dailyGoal;
    void haptic(reached ? "success" : "light");
    if (reached) toast.success(`${a.dailyGoal} today. You did it.`);
  };
  const down = () => {
    onTap(-1);
    void haptic("light");
  };
  return (
    <section aria-label="Counter">
      <button
        type="button"
        onClick={up}
        aria-label={`Count one more: ${a.body}`}
        className="relative flex min-h-[52dvh] w-full touch-manipulation flex-col items-center justify-center gap-6 overflow-hidden rounded-3xl bg-card p-6 text-center ring-1 ring-primary/30 outline-none select-none active:bg-primary/10 focus-visible:ring-3"
      >
        <span className="absolute inset-x-0 bottom-0 bg-primary/10 transition-[height]" style={{ height: `${progress * 100}%` }} aria-hidden="true" />
        <span className="relative max-w-full text-2xl leading-snug font-semibold text-balance break-words">{a.body}</span>
        <span className="relative text-8xl font-bold text-primary tabular" data-testid="affirmation-count" aria-live="polite">
          {a.today}
        </span>
        <span className="relative text-sm text-muted-foreground">
          {a.dailyGoal > 0 ? `of ${a.dailyGoal} today` : "today"} · {a.total} all time
          <span className="mt-1 block">Say it, then tap anywhere here</span>
        </span>
      </button>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="secondary" className="h-12 touch-manipulation" disabled={a.today === 0} onClick={down}>
          <Minus /> Take one back
        </Button>
        <Button variant="secondary" className="h-12" onClick={onEdit}>
          <Pencil /> Edit
        </Button>
      </div>
    </section>
  );
}

export function AffirmationList({ affirmations, currentId, onPick }: { affirmations: AffirmationView[]; currentId?: string; onPick: (id: string) => void }) {
  return (
    <section>
      <SectionTitle>Yours</SectionTitle>
      <ul className="space-y-2">
        {affirmations.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              aria-pressed={a.id === currentId}
              onClick={() => onPick(a.id)}
              className={cn("flex w-full items-center gap-3 rounded-xl bg-card px-3 py-3 text-left ring-1", a.id === currentId ? "ring-primary/50" : "ring-border")}
            >
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{a.body}</span>
              <span className="text-sm font-semibold text-primary tabular">{a.dailyGoal > 0 ? `${a.today}/${a.dailyGoal}` : a.today}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
