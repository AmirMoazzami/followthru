"use client";

import { useState } from "react";
import { AudioLines, Check, Loader2, Send, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { mutate } from "swr";
import { MicButton } from "@/components/app/mic-button";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/client/api";
import { say, useDraft } from "@/lib/client/drafts";
import type { TalkResult } from "@/lib/types";

const refresh = () => Promise.all(["/api/todos", "/api/memories", "/api/journal"].map((key) => mutate(key)));

export async function sendTalk(body: { text: string; mode: "now" | "evening"; mood?: number | null }): Promise<TalkResult> {
  const result = await api<TalkResult>("/api/talk", { body });
  await refresh();
  return result;
}

/** What was understood and changed, with a way back. */
export function TalkOutcome({ result, onUndone }: { result: TalkResult; onUndone: () => void }) {
  const [busy, setBusy] = useState(false);
  const undo = async () => {
    setBusy(true);
    try {
      await api("/api/talk/undo", { body: { id: result.undoId } });
      await refresh();
      toast.success("Put back the way it was");
      onUndone();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3 rounded-2xl bg-primary/10 p-4 ring-1 ring-primary/25" role="status" data-testid="talk-result">
      {result.reply && <p className="text-sm font-medium whitespace-pre-wrap">{result.reply}</p>}
      {result.changes.length > 0 && (
        <ul className="space-y-1.5 text-sm">
          {result.changes.map((change, i) => (
            <li key={i} className="flex gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-primary" /> <span className="min-w-0 break-words">{change}</span>
            </li>
          ))}
        </ul>
      )}
      {result.undoId && (
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={undo}>
          {busy ? <Loader2 className="animate-spin" /> : <Undo2 />} Undo
        </Button>
      )}
    </div>
  );
}

/** Always one tap away: say what changed, what to remember or what to plan. */
export function TalkButton() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useDraft("talk");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TalkResult | null>(null);

  const send = async (said: string) => {
    if (said.trim() === "" || busy) return;
    setBusy(true);
    setResult(null);
    try {
      setResult(await sendTalk({ text: said, mode: "now" }));
      setText("");
    } catch (error) {
      setText(said);
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        aria-label="Tell FollowThru"
        className="inline-flex size-10 items-center justify-center rounded-full text-primary hover:bg-muted"
        onClick={() => {
          setResult(null);
          setOpen(true);
        }}
      >
        <AudioLines className="size-5" />
      </button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-md overflow-y-auto pb-safe">
            <DrawerHeader>
              <DrawerTitle className="text-xl font-semibold">Tell FollowThru</DrawerTitle>
              <DrawerDescription>&quot;Move the gym to 6pm&quot;, &quot;I finished the report&quot;, &quot;remember the garage code is 4412&quot;.</DrawerDescription>
            </DrawerHeader>
            <form
              className="space-y-3 px-4 pb-6"
              onSubmit={(e) => {
                e.preventDefault();
                void send(text);
              }}
            >
              {result && <TalkOutcome result={result} onUndone={() => setResult(null)} />}
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="What changed? What should I remember?"
                aria-label="What should change?"
                className="max-h-[40dvh] min-h-20"
              />
              <Button type="submit" size="xl" className="w-full" disabled={busy || text.trim() === ""}>
                {busy ? <Loader2 className="animate-spin" /> : <Send />} {busy ? "Working on it…" : "Do it"}
              </Button>
              <MicButton big disabled={busy} onText={(said) => void send(say(said)(text))} onLeave={(said) => setText(say(said))} />
            </form>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
