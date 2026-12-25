"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ClipboardCheck, Loader2, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { TurnOnAi } from "@/components/app/ai-permission";
import { LongText } from "@/components/app/long-text";
import { MicButton } from "@/components/app/mic-button";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/client/api";
import { say, useDraft } from "@/lib/client/drafts";
import { useChallenges, useCoach } from "@/lib/client/hooks";
import { haptic } from "@/lib/client/native";
import type { CoachMessageView, PublicConfig } from "@/lib/types";

type CoachProvider = PublicConfig["coachProvider"];

const EMPTY_CHAT: { messages: CoachMessageView[]; provider: CoachProvider } = { messages: [], provider: "builtin" };

const PROMPTS = [
  "What should I do today?",
  "What are my don'ts?",
  "I want to skip today.",
  "Should I order takeout?",
  "How am I doing?",
  "I'm about to quit.",
];

export function CoachScreen() {
  const params = useSearchParams();
  const { data, mutate } = useCoach();
  const { data: bets, mutate: refreshBets } = useChallenges();
  const [draft, setDraft] = useDraft("coach");
  const quitting = params.get("prompt") === "quit";
  useEffect(() => {
    if (quitting) setDraft("I want to quit my goal.");
  }, [quitting, setDraft]);
  const [sending, setSending] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const messages = data?.messages ?? [];
  const checkinDue = (bets?.live ?? []).some(
    (c) => c.status === "active" && c.today?.tasks.some((t) => t.kind === "coach" && t.canCheckIn),
  );

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [messages.length]);

  const send = async (text: string, checkin: boolean) => {
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    setDraft("");
    const optimistic: CoachMessageView = {
      id: `local-${Date.now()}`,
      role: "user",
      content: message,
      kind: checkin ? "checkin" : "chat",
      createdAt: new Date().toISOString(),
    };
    // Mutating makes SWR drop a history request that is still in flight. When that happens
    // before the first load, start from an empty chat and refetch once the reply is in.
    let historyMissing = false;
    await mutate(
      (current) => {
        historyMissing = current === undefined;
        const base = current ?? EMPTY_CHAT;
        return { ...base, messages: [...base.messages, optimistic] };
      },
      { revalidate: false },
    );
    try {
      const res = await api<{ userMessage: CoachMessageView; reply: CoachMessageView; provider: CoachProvider; checkedIn: number }>(
        "/api/coach",
        { body: { message, checkin } },
      );
      await mutate(
        (current) => ({
          provider: res.provider,
          messages: [
            ...(current ?? EMPTY_CHAT).messages.filter((m) => m.id !== optimistic.id),
            res.userMessage,
            res.reply,
          ],
        }),
        { revalidate: historyMissing },
      );
      if (res.checkedIn > 0) {
        void haptic("success");
        toast.success("Coach check-in recorded");
        void refreshBets();
      }
    } catch (error) {
      toast.error(errorMessage(error));
      setDraft(message);
      await mutate();
    } finally {
      setSending(false);
    }
  };

  const feedback = async () => {
    if (sending) return;
    setSending(true);
    try {
      await api("/api/coach/feedback", { method: "POST" });
    } catch (error) {
      toast.error(errorMessage(error));
    }
    await mutate();
    setSending(false);
  };

  return (
    <div className="flex h-[calc(100dvh-12.5rem)] flex-col lg:mx-auto lg:h-[calc(100dvh-9rem)] lg:max-w-3xl">
      <div className="mb-3">
        <h1 className="text-2xl font-semibold tracking-tight">Coach</h1>
        <p className="text-sm text-muted-foreground">
          {data?.provider && data.provider !== "builtin"
            ? "Ask anything. Your coach knows your goals, your day and what you told it."
            : "Ask anything. Your coach works from your goals and deadlines."}
        </p>
        <TurnOnAi />
      </div>

      <div ref={scroller} className="flex-1 space-y-3 overflow-y-auto pr-1" aria-live="polite">
        {messages.length === 0 && (
          <div className="rounded-2xl bg-card p-4 text-sm ring-1 ring-border">
            <p className="font-medium">Tell me where you are.</p>
            <p className="mt-1 text-muted-foreground">
              &quot;What should I do today?&quot;, &quot;I want to skip&quot;, or &quot;should I have a drink?&quot;. You get a
              straight answer tied to the money you put down.
            </p>
          </div>
        )}
        {messages.map((message) => (
          <div key={message.id} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div
              className={
                message.role === "user"
                  ? "max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-sm whitespace-pre-wrap text-primary-foreground"
                  : "max-w-[85%] rounded-2xl rounded-bl-md bg-card px-3.5 py-2.5 text-sm whitespace-pre-wrap ring-1 ring-border"
              }
            >
              {message.kind === "checkin" && message.role === "user" && (
                <p className="mb-1 text-[11px] font-semibold tracking-wide uppercase opacity-70">Daily check-in</p>
              )}
              {message.kind !== "chat" && message.kind !== "checkin" && (
                <p className="mb-1 text-[11px] font-semibold tracking-wide text-primary uppercase">
                  {message.kind === "feedback" ? "Your day" : message.kind === "warning" ? "Watch out today" : "Checking in"}
                </p>
              )}
              <LongText text={message.content} />
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-start">
            <div className="rounded-2xl bg-card px-3.5 py-2.5 ring-1 ring-border">
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            </div>
          </div>
        )}
      </div>

      <div className="mt-3 space-y-2">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {checkinDue && (
            <Button
              size="sm"
              disabled={sending}
              onClick={() => send("Checking in for today.", true)}
              data-testid="coach-checkin"
            >
              <Sparkles /> Daily check-in
            </Button>
          )}
          <Button size="sm" variant="secondary" className="shrink-0" disabled={sending} onClick={feedback}>
            <ClipboardCheck /> Give me feedback on today
          </Button>
          {PROMPTS.map((prompt) => (
            <Button key={prompt} size="sm" variant="secondary" className="shrink-0" disabled={sending} onClick={() => send(prompt, false)}>
              {prompt}
            </Button>
          ))}
        </div>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(draft, false);
          }}
        >
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(draft, false);
              }
            }}
            placeholder="Ask your coach…"
            rows={1}
            aria-label="Message your coach"
            className="max-h-32 min-h-12 flex-1 resize-none"
          />
          <MicButton disabled={sending} onText={(said) => void send(say(said)(draft), false)} onLeave={(said) => setDraft(say(said))} />
          <Button type="submit" size="icon-lg" disabled={sending || draft.trim() === ""} aria-label="Send">
            {sending ? <Loader2 className="animate-spin" /> : <Send />}
          </Button>
        </form>
      </div>
    </div>
  );
}
