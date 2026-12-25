import { DateTime } from "luxon";

/** 1 = high, 2 = medium, 3 = low. */
export type Priority = 1 | 2 | 3;

export const DAY_START_MINUTES = 8 * 60;
export const DAY_END_MINUTES = 22 * 60;
/** Time kept free before each bet deadline, so the planner never books over money on the line. */
export const BET_BUFFER_MINUTES = 30;
export const POSTPONE_GAP_MINUTES = 30;
const STEP_MS = 5 * 60_000;
const SEARCH_DAYS = 14;

export interface PlanItem {
  id: string;
  priority: Priority;
  durationMinutes: number;
  scheduledAt: number;
  fixed: boolean;
}

export interface Interval {
  start: number;
  end: number;
}

/** The hours to plan in. `openFrom` is set when the day was started before its usual first hour. */
export interface DayWindow {
  startMinutes: number;
  endMinutes: number;
  openFrom?: number;
}

export const DEFAULT_WINDOW: DayWindow = { startMinutes: DAY_START_MINUTES, endMinutes: DAY_END_MINUTES };

export interface Move {
  id: string;
  scheduledAt: number;
}

const minutes = (n: number) => n * 60_000;
const spanOf = (item: Pick<PlanItem, "scheduledAt" | "durationMinutes">): Interval => ({
  start: item.scheduledAt,
  end: item.scheduledAt + minutes(item.durationMinutes),
});
const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;
const roundUp = (ms: number) => Math.ceil(ms / STEP_MS) * STEP_MS;

export function betInterval(dueAt: number): Interval {
  return { start: dueAt - minutes(BET_BUFFER_MINUTES), end: dueAt };
}

/** First free gap at or after `after`, inside waking hours, looking at `days` local days. */
export function findSlot(opts: {
  after: number;
  durationMinutes: number;
  busy: Interval[];
  zone: string;
  days?: number;
  window?: DayWindow;
}): number | null {
  const window = opts.window ?? DEFAULT_WINDOW;
  const length = minutes(opts.durationMinutes);
  const busy = [...opts.busy].sort((a, b) => a.start - b.start);
  const firstDay = DateTime.fromMillis(opts.after, { zone: opts.zone }).startOf("day");
  for (let d = 0; d < (opts.days ?? SEARCH_DAYS); d++) {
    const day = firstDay.plus({ days: d });
    const at = (m: number) => day.set({ hour: Math.floor(m / 60), minute: m % 60 }).toMillis();
    const dayEnd = at(window.endMinutes);
    let dayStart = at(window.startMinutes);
    if (window.openFrom !== undefined && window.openFrom >= day.toMillis()) dayStart = Math.min(dayStart, window.openFrom);
    let start = roundUp(Math.max(dayStart, opts.after));
    for (const block of busy) {
      if (block.end <= start) continue;
      if (block.start >= start + length) break;
      start = roundUp(block.end);
    }
    if (start + length <= dayEnd) return start;
  }
  return null;
}

/**
 * Finds a time for `item` at or after `after`. A free gap that day wins. If the day is full, a
 * higher priority item takes the place of lower priority ones, which move to their next free gap.
 * Otherwise it goes to the next day with room. Fixed items and bet deadlines never move.
 */
export function placeItem(
  item: PlanItem,
  others: PlanItem[],
  bets: Interval[],
  after: number,
  zone: string,
  window: DayWindow = DEFAULT_WINDOW,
): { scheduledAt: number; displaced: Move[] } | null {
  const search = { after, durationMinutes: item.durationMinutes, zone, window };
  const everything = [...bets, ...others.map(spanOf)];
  const free = findSlot({ ...search, busy: everything, days: 1 });
  if (free !== null) return { scheduledAt: free, displaced: [] };

  const canMove = (o: PlanItem) => !o.fixed && o.priority > item.priority;
  const taken = findSlot({ ...search, busy: [...bets, ...others.filter((o) => !canMove(o)).map(spanOf)], days: 1 });
  if (taken !== null) {
    const mine = spanOf({ ...item, scheduledAt: taken });
    const bumped = others.filter((o) => canMove(o) && overlaps(spanOf(o), mine)).sort(byPriority);
    const busy = [...bets, mine, ...others.filter((o) => !bumped.includes(o)).map(spanOf)];
    const displaced: Move[] = [];
    for (const o of bumped) {
      const slot = findSlot({ after, durationMinutes: o.durationMinutes, busy, zone, window });
      if (slot === null) return null;
      busy.push(spanOf({ ...o, scheduledAt: slot }));
      displaced.push({ id: o.id, scheduledAt: slot });
    }
    return { scheduledAt: taken, displaced };
  }

  const later = findSlot({ ...search, busy: everything });
  return later === null ? null : { scheduledAt: later, displaced: [] };
}

function byPriority(a: PlanItem, b: PlanItem) {
  return a.priority - b.priority || a.scheduledAt - b.scheduledAt || a.id.localeCompare(b.id);
}

/** Moves whatever flexible items sit where `item` was just put to their next free gap after `now`. */
export function makeRoom(
  item: PlanItem,
  others: PlanItem[],
  bets: Interval[],
  now: number,
  zone: string,
  window: DayWindow = DEFAULT_WINDOW,
): Move[] {
  const mine = spanOf(item);
  const bumped = others.filter((o) => !o.fixed && overlaps(spanOf(o), mine)).sort(byPriority);
  const busy = [...bets, mine, ...others.filter((o) => !bumped.includes(o)).map(spanOf)];
  const moves: Move[] = [];
  for (const o of bumped) {
    const slot = findSlot({ after: now, durationMinutes: o.durationMinutes, busy, zone, window });
    if (slot === null) continue;
    busy.push(spanOf({ ...o, scheduledAt: slot }));
    moves.push({ id: o.id, scheduledAt: slot });
  }
  return moves;
}

/**
 * Lays out what is left of today again: highest priority first, shorter items filling the gaps,
 * and whatever does not fit moving to the next day with room. Returns only the items that changed.
 */
export function replanDay(
  items: PlanItem[],
  bets: Interval[],
  now: number,
  zone: string,
  window: DayWindow = DEFAULT_WINDOW,
): Move[] {
  const endOfToday = DateTime.fromMillis(now, { zone }).endOf("day").toMillis();
  const movable = items.filter((i) => !i.fixed && i.scheduledAt <= endOfToday).sort(byPriority);
  const busy = [...bets, ...items.filter((i) => !movable.includes(i)).map(spanOf)];
  const moves: Move[] = [];
  for (const item of movable) {
    const slot = findSlot({ after: now, durationMinutes: item.durationMinutes, busy, zone, window });
    const scheduledAt = slot ?? item.scheduledAt;
    busy.push(spanOf({ ...item, scheduledAt }));
    if (scheduledAt !== item.scheduledAt) moves.push({ id: item.id, scheduledAt });
  }
  return moves;
}
