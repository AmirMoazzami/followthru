"use client";

import { useCallback, useRef, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { LONG_TEXT } from "@/lib/catalog";

/** What is written or said but not saved yet. Kept in memory only, so another screen doesn't wipe it and signing out does. */
const drafts = new Map<string, string>();
const watching = new Set<() => void>();
const subscribe = (onChange: () => void) => {
  watching.add(onChange);
  return () => void watching.delete(onChange);
};

export type SetDraft = (next: string | ((now: string) => string)) => void;

export function setDraft(key: string, next: Parameters<SetDraft>[0]) {
  const text = typeof next === "function" ? next(drafts.get(key) ?? "") : next;
  if (text.length > LONG_TEXT) toast.error("That's as long as one entry can be. Save it, then go on in a new one.", { id: "draft-full" });
  drafts.set(key, text.slice(0, LONG_TEXT));
  watching.forEach((tell) => tell());
}

export function useDraft(key: string): [string, SetDraft] {
  const text = useSyncExternalStore(subscribe, () => drafts.get(key) ?? "", () => "");
  return [text, useCallback((next) => setDraft(key, next), [key])];
}

/** Adds what was said behind what is already there. */
export const say = (said: string) => (now: string) => (now.trim() === "" ? said : `${now.trimEnd()} ${said}`);

/** For the text field someone is talking into: keeps the newest words in view. */
export function useSaid(setDraft: SetDraft) {
  const field = useRef<HTMLTextAreaElement>(null);
  const onSaid = (said: string) => {
    setDraft(say(said));
    requestAnimationFrame(() => field.current?.scrollTo({ top: field.current.scrollHeight }));
  };
  return { field, onSaid };
}
