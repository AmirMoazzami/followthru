"use client";

import { useSyncExternalStore } from "react";
import type { AffirmationDraft } from "@/components/app/affirmation-parts";
import type { AffirmationView } from "@/lib/types";
import { localTimezone } from "./native";
import { dateKey } from "./plan";

/** Affirmations for people without an account. They live in this browser only and are never sent anywhere. */
interface Saved extends AffirmationDraft {
  id: string;
  total: number;
  /** The last day it was counted, and how often that day. */
  date: string;
  count: number;
}

const KEY = "ft_open_affirmations";
const MAX_SAVED = 30;
const listeners = new Set<() => void>();
let saved: Saved[] | null = null;
/** False once the browser refuses to store: then it only counts while the page is open. */
let stores = true;

const today = () => dateKey(Date.now(), localTimezone());

function valid(value: unknown): value is Saved {
  const v = value as Saved;
  return typeof v?.id === "string" && typeof v.body === "string" && typeof v.date === "string" && [v.dailyGoal, v.total, v.count].every(Number.isFinite);
}

function load(): Saved[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter(valid) : [];
  } catch {
    return [];
  }
}

const read = () => (saved ??= load());

/** Starts from what is stored now, so another tab's taps aren't overwritten. */
function change(edit: (list: Saved[]) => Saved[]) {
  saved = edit(stores ? load() : read());
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    stores = false;
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  const refresh = () => {
    saved = load();
    listener();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) refresh();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export const openAffirmations = {
  add(draft: AffirmationDraft): string {
    if (read().length >= MAX_SAVED) throw new Error("That's a lot already. Delete one first.");
    const id = `own_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    change((list) => [{ ...draft, id, total: 0, date: today(), count: 0 }, ...list]);
    return id;
  },
  edit: (id: string, draft: AffirmationDraft) => change((list) => list.map((a) => (a.id === id ? { ...a, ...draft } : a))),
  remove: (id: string) => change((list) => list.filter((a) => a.id !== id)),
  tap(id: string, delta: 1 | -1) {
    const date = today();
    change((list) =>
      list.map((a) => {
        if (a.id !== id) return a;
        const count = a.date === date ? a.count : 0;
        return count + delta < 0 ? a : { ...a, date, count: count + delta, total: Math.max(0, a.total + delta) };
      }),
    );
  },
};

/** Null on the server and for the first paint, where there is no browser list to read. */
export function useOpenAffirmations(): ((date: string) => AffirmationView[]) | null {
  const list = useSyncExternalStore<Saved[] | null>(subscribe, read, () => null);
  return list && ((date) => list.map((a) => ({ id: a.id, body: a.body, dailyGoal: a.dailyGoal, today: a.date === date ? a.count : 0, total: a.total })));
}
