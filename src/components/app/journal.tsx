"use client";

import { useState } from "react";
import { Angry, CalendarCheck, Frown, Laugh, Loader2, Meh, Smile } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { SectionTitle } from "@/components/app/bits";
import { LongText } from "@/components/app/long-text";
import { MicButton } from "@/components/app/mic-button";
import { sendTalk, TalkOutcome } from "@/components/app/talk";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/client/api";
import { setDraft, useDraft, useSaid } from "@/lib/client/drafts";
import { useJournal, useMe } from "@/lib/client/hooks";
import { clockLabel, dateKey, dayLabel, useNow } from "@/lib/client/plan";
import type { JournalEntryView, TalkResult } from "@/lib/types";

const MOODS = [
  { value: 1, label: "Rough", icon: Angry },
  { value: 2, label: "Low", icon: Frown },
  { value: 3, label: "Okay", icon: Meh },
  { value: 4, label: "Good", icon: Smile },
  { value: 5, label: "Great", icon: Laugh },
];

function EntryForm({ entry, onSaved, onCancel }: { entry?: JournalEntryView; onSaved: () => Promise<unknown>; onCancel?: () => void }) {
  // What is typed or said stays while they look at another screen. An edit starts from the saved entry.
  const [body, setBody] = useDraft(entry ? `journal-${entry.id}` : "journal");
  const { field, onSaid } = useSaid(setBody);
  const [mood, setMood] = useState<number | null>(entry?.mood ?? null);
  const [busy, setBusy] = useState(false);
  const [planned, setPlanned] = useState<TalkResult | null>(null);

  const saveAndPlan = async () => {
    setBusy(true);
    setPlanned(null);
    try {
      setPlanned(await sendTalk({ text: body, mode: "evening", mood }));
      setBody("");
      setMood(null);
    } catch (error) {
      toast.error(errorMessage(error));
      // The entry is saved before the planning starts, so show it if it is there.
      await onSaved();
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      await api(entry ? `/api/journal/${entry.id}` : "/api/journal", { method: entry ? "PATCH" : "POST", body: { body, mood } });
      if (!entry) {
        setBody("");
        setMood(null);
      }
      await onSaved();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-border"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex justify-between gap-1" role="group" aria-label="How do you feel?">
        {MOODS.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            aria-pressed={mood === value}
            onClick={() => setMood(mood === value ? null : value)}
            className={cn(
              "flex flex-1 flex-col items-center gap-1 rounded-xl py-2 text-[11px]",
              mood === value ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted",
            )}
          >
            <Icon className="size-5" /> {label}
          </button>
        ))}
      </div>
      <Textarea
        ref={field}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="What happened today? What got in the way? What do you need to do tomorrow?"
        aria-label={entry ? "Edit entry" : "Journal entry"}
        className="max-h-[32dvh] min-h-32"
      />
      {planned && <TalkOutcome result={planned} onUndone={() => setPlanned(null)} />}
      <div className="flex flex-wrap justify-end gap-2">
        <MicButton live disabled={busy} onText={onSaid} />
        {onCancel && (
          <Button type="button" variant="ghost" className="h-10 px-4" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant={entry ? "default" : "secondary"} className="h-10 px-4" disabled={busy || body.trim() === ""}>
          Save entry
        </Button>
      </div>
      {!entry && (
        <Button type="button" size="xl" className="w-full" disabled={busy || body.trim() === ""} onClick={() => void saveAndPlan()}>
          {busy ? <Loader2 className="animate-spin" /> : <CalendarCheck />} Save and plan tomorrow
        </Button>
      )}
    </form>
  );
}

function Entry({ entry, timezone, onChanged }: { entry: JournalEntryView; timezone: string; onChanged: () => Promise<unknown> }) {
  const [mode, setMode] = useState<"view" | "edit" | "confirm">("view");
  const mood = MOODS.find((m) => m.value === entry.mood);
  if (mode === "edit") {
    return (
      <EntryForm
        entry={entry}
        onCancel={() => setMode("view")}
        onSaved={async () => {
          await onChanged();
          setMode("view");
        }}
      />
    );
  }
  const remove = async () => {
    try {
      await api(`/api/journal/${entry.id}`, { method: "DELETE" });
    } catch (error) {
      toast.error(errorMessage(error));
    }
    await onChanged();
  };
  return (
    <article className="rounded-2xl bg-card p-4 ring-1 ring-border">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {mood && <mood.icon className="size-4 text-primary" aria-label={mood.label} />}
        <time dateTime={entry.createdAt}>{clockLabel(Date.parse(entry.createdAt), timezone)}</time>
        <span className="ml-auto flex gap-1">
          {mode === "confirm" ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setMode("view")}>Keep</Button>
              <Button size="sm" variant="destructive" onClick={remove}>Delete for good</Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="ghost" onClick={() => {
                setDraft(`journal-${entry.id}`, entry.body);
                setMode("edit");
              }}>Edit</Button>
              <Button size="sm" variant="ghost" onClick={() => setMode("confirm")}>Delete</Button>
            </>
          )}
        </span>
      </div>
      <p className="mt-2 text-sm break-words whitespace-pre-wrap"><LongText text={entry.body} /></p>
    </article>
  );
}

export function Journal() {
  const { data: me } = useMe();
  const { data, error, mutate } = useJournal();
  const now = useNow();
  const timezone = me?.user.timezone ?? "UTC";
  const today = dateKey(now, timezone);
  const days = [...new Set((data?.entries ?? []).map((e) => e.date))];
  return (
    <div className="space-y-6">
      <EntryForm onSaved={() => mutate()} />
      {!data && !error && <Skeleton className="h-24 w-full rounded-2xl" />}
      {!data && error && <p className="text-sm text-danger">{errorMessage(error)}</p>}
      {data?.entries.length === 0 && (
        <p className="text-center text-sm text-muted-foreground">Your entries show up here, on your account only.</p>
      )}
      {days.map((day) => (
        <section key={day} className="space-y-2">
          <SectionTitle>{dayLabel(day, today)}</SectionTitle>
          {data?.entries.filter((e) => e.date === day).map((entry) => (
            <Entry key={entry.id} entry={entry} timezone={timezone} onChanged={() => mutate()} />
          ))}
        </section>
      ))}
    </div>
  );
}
