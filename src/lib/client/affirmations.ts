"use client";

import { useEffect, useSyncExternalStore } from "react";
import useSWR, { mutate } from "swr";
import type { AffirmationView } from "@/lib/types";
import { api, ApiError, fetcher } from "./api";
import { useMe } from "./hooks";
import { dateKey, useNow } from "./plan";

/**
 * Taps count on screen at once and are sent together a moment later. Until the server has them they
 * stay on the device, so nothing is lost offline or when the app closes right after a tap.
 */
interface Waiting {
  delta: number;
  /** On its way. The same batch name is used again if the answer never came. */
  sending?: { batch: string; delta: number };
}
type Taps = Record<string, Waiting>;
type List = { affirmations: AffirmationView[] };

const KEY = "ft_affirmation_taps";
const SEND_AFTER_MS = 600;
const NONE: Taps = {};
const listeners = new Set<() => void>();
let taps: Taps | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let busy = false;
/** Lists on their way from the server. */
let loading = 0;

const keyOf = (id: string, date: string) => `${id}|${date}`;
const listKey = (date: string) => `/api/affirmations?date=${date}`;
const isListKey = (key: unknown) => typeof key === "string" && key.startsWith(listKey(""));

async function loadList(path: string): Promise<List> {
  loading += 1;
  try {
    return await fetcher<List>(path);
  } finally {
    loading -= 1;
  }
}

function read(): Taps {
  if (taps) return taps;
  try {
    taps = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Taps;
  } catch {
    taps = {};
  }
  return taps;
}

function write(key: string, value: Waiting | null) {
  const next = { ...read() };
  if (value && (value.delta !== 0 || value.sending)) next[key] = value;
  else delete next[key];
  taps = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage unavailable: they still count while the app is open
  }
  listeners.forEach((l) => l());
}

async function send() {
  if (busy) return;
  busy = true;
  let reload = false;
  try {
    for (const [key, first] of Object.entries(read())) {
      const [id, date] = key.split("|");
      const sending = first.sending ?? { batch: crypto.randomUUID(), delta: first.delta };
      if (!first.sending) write(key, { delta: 0, sending });
      try {
        await api(`/api/affirmations/${id}/count`, { body: { date, ...sending } });
      } catch (error) {
        // Offline or a server hiccup: kept for the next try. Refused, such as a deleted affirmation: dropped.
        if (!(error instanceof ApiError) || error.status === 401 || error.status === 429 || error.status >= 500) return;
        write(key, { delta: read()[key]?.delta ?? 0 });
        continue;
      }
      // Counted on the server, so it moves from here to the list in one step.
      await mutate<List>(
        listKey(date),
        (list) => {
          // SWR drops a list that is on its way while this one changes. Without asking again, a first load would never show.
          // After a second try too: the list only names the latest sets of taps, so it can't always tell if the first one counted.
          reload ||= !list || loading > 0 || first.sending !== undefined;
          return (
            list && {
              affirmations: list.affirmations.map((a) =>
                a.id === id && !a.batches?.includes(sending.batch)
                  ? {
                      ...a,
                      today: Math.max(0, a.today + sending.delta),
                      total: Math.max(0, a.total + sending.delta),
                      batches: [sending.batch, ...(a.batches ?? [])],
                    }
                  : a,
              ),
            }
          );
        },
        { revalidate: false },
      );
      write(key, { delta: read()[key]?.delta ?? 0 });
    }
  } finally {
    busy = false;
    if (reload) void mutate(isListKey);
  }
  if (Object.keys(read()).length > 0) sendSoon();
}

function sendSoon() {
  clearTimeout(timer);
  timer = setTimeout(() => void send(), SEND_AFTER_MS);
}

export function tapAffirmation(id: string, date: string, delta: 1 | -1) {
  const key = keyOf(id, date);
  const waiting = read()[key] ?? { delta: 0 };
  write(key, { ...waiting, delta: waiting.delta + delta });
  sendSoon();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Today's affirmations with every tap counted, sent or not. */
export function useAffirmations() {
  const { data: me } = useMe();
  const now = useNow();
  const date = me ? dateKey(now, me.user.timezone) : null;
  const { data, error, mutate: refresh } = useSWR(date && listKey(date), loadList);
  const waiting = useSyncExternalStore(subscribe, read, () => NONE);

  useEffect(() => {
    void send();
    window.addEventListener("online", sendSoon);
    return () => window.removeEventListener("online", sendSoon);
  }, []);

  const affirmations = data?.affirmations.map((a) => {
    const w = date ? waiting[keyOf(a.id, date)] : undefined;
    // A list loaded in the middle of a run of taps can already have the ones on their way. Adding them again
    // would count them twice for a moment, or for longer when the answer never came.
    const sending = w?.sending && !a.batches?.includes(w.sending.batch) ? w.sending.delta : 0;
    const extra = (w?.delta ?? 0) + sending;
    return { ...a, today: Math.max(0, a.today + extra), total: Math.max(0, a.total + extra) };
  });
  return { affirmations, date, error, refresh };
}
