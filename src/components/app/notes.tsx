"use client";

import { useState } from "react";
import { HeartPulse, Loader2, Plus, StickyNote, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { SectionTitle } from "@/components/app/bits";
import { NoGoList } from "@/components/app/focus";
import { LongText } from "@/components/app/long-text";
import { MicButton } from "@/components/app/mic-button";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/client/api";
import { useDraft, useSaid } from "@/lib/client/drafts";
import { useMemories } from "@/lib/client/hooks";
import type { MemoryView } from "@/lib/types";

function Item({ memory, onChanged }: { memory: MemoryView; onChanged: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const struggle = memory.kind === "struggle";
  const run = async (init: { method: string; body?: unknown }) => {
    setBusy(true);
    try {
      await api(`/api/memories/${memory.id}`, init);
      await onChanged();
    } catch (error) {
      toast.error(errorMessage(error));
      setBusy(false);
    }
  };
  const Icon = struggle ? HeartPulse : StickyNote;
  return (
    <li className="flex items-start gap-3 rounded-xl bg-card px-3 py-2.5 ring-1 ring-border" data-testid="memory">
      <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm break-words whitespace-pre-wrap"><LongText text={memory.body} /></p>
      {struggle && (
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ method: "PATCH", body: { resolved: true } })}>
          It&apos;s better
        </Button>
      )}
      <Button size="icon" variant="ghost" className="size-8" disabled={busy} aria-label={`Forget: ${memory.body.slice(0, 60)}`} onClick={() => run({ method: "DELETE" })}>
        <Trash2 />
      </Button>
    </li>
  );
}

/** Everything FollowThru remembers, in plain sight, so nothing is kept that you can't remove. */
export function Notes() {
  const { data, error, mutate } = useMemories();
  const [body, setBody] = useDraft("note");
  const { field, onSaid } = useSaid(setBody);
  const [busy, setBusy] = useState(false);
  const memories = data?.memories ?? [];
  const struggles = memories.filter((m) => m.kind === "struggle");
  const rest = memories.filter((m) => m.kind !== "struggle");

  const add = async () => {
    if (body.trim() === "" || busy) return;
    setBusy(true);
    try {
      await api("/api/memories", { body: { body } });
      setBody("");
      await mutate();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <form
        className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-border"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <Textarea ref={field} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Anything you want to keep: an idea, a code, a name." aria-label="New note" className="max-h-[32dvh] min-h-20" />
        <div className="flex justify-end gap-2">
          <MicButton live disabled={busy} onText={onSaid} />
          <Button type="submit" className="h-10 px-4" disabled={busy || body.trim() === ""}>
            {busy ? <Loader2 className="animate-spin" /> : <Plus />} Keep it
          </Button>
        </div>
      </form>
      {!data && !error && <Skeleton className="h-24 w-full rounded-2xl" />}
      {!data && error && <p className="text-sm text-danger">{errorMessage(error)}</p>}
      {struggles.length > 0 && (
        <section>
          <SectionTitle>Your coach checks back on</SectionTitle>
          <ul className="space-y-2">{struggles.map((m) => <Item key={m.id} memory={m} onChanged={() => mutate()} />)}</ul>
        </section>
      )}
      <NoGoList />
      {rest.length > 0 && (
        <section>
          <SectionTitle>Remembered</SectionTitle>
          <ul className="space-y-2">{rest.map((m) => <Item key={m.id} memory={m} onChanged={() => mutate()} />)}</ul>
        </section>
      )}
      {data && memories.length === 0 && (
        <p className="text-center text-sm text-muted-foreground">Your notes and what your coach remembers show up here, on your account only.</p>
      )}
    </div>
  );
}
