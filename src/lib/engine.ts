import { DateTime } from "luxon";
import { PLATFORM_FEE_PERCENT } from "./catalog";
import { missedDayCents, type ForfeitPlan } from "./forfeit";

export type { ForfeitPlan };

export type TaskKind = "task" | "coach";
export type DayRowStatus = "done" | "late" | "overdue" | "missed" | "excused";
export type TaskStatus = "upcoming" | DayRowStatus;
export type ChallengeStatus =
  | "pending_payment"
  | "active"
  | "completed"
  | "failed"
  | "quit"
  | "cancelled";

export interface EngineChallenge {
  id: string;
  status: ChallengeStatus;
  timezone: string;
  startDate: string;
  days: number;
  stakeCents: number;
  latePenaltyPct: number;
  lifelines: number;
  forfeitedCents: number;
  forfeitPlan: ForfeitPlan;
  /** "steps": how many missed days it takes to lose everything. */
  forfeitSteps: number;
  /** "daily": the share of the deposit each missed day takes. */
  forfeitPct: number;
  /** Days that already took their share. */
  takenDates: string[];
  activatedAt: string | null;
  clockOffsetMinutes: number;
}

export interface EngineTask {
  id: string;
  kind: TaskKind;
  title: string;
  dueMinutes: number;
  daysMask: number;
  remindMinutes: number;
  position: number;
}

export interface EngineTaskDay {
  taskId: string;
  localDate: string;
  status: DayRowStatus;
  checkedInAt: string | null;
  penaltyCents: number;
}

export type EngineAction =
  | { type: "excuse"; taskId: string; localDate: string }
  | { type: "overdue"; taskId: string; localDate: string; penaltyCents: number }
  | { type: "missed"; taskId: string; localDate: string; strikes: number }
  | { type: "take"; localDate: string; amountCents: number; strikes: number }
  | { type: "fail"; reason: "strikes" | "drained"; remainingCents: number }
  | { type: "complete"; remainingCents: number };

export const ALL_DAYS_MASK = 127;

/** Late still counts as done. It costs a penalty, not the day. */
export function countsAsDone(status: DayRowStatus): boolean {
  return status === "done" || status === "late";
}

export function splitForfeit(amountCents: number) {
  const platformCents = Math.round((amountCents * PLATFORM_FEE_PERCENT) / 100);
  return { charityCents: amountCents - platformCents, platformCents };
}

export function latePenaltyCents(c: Pick<EngineChallenge, "stakeCents" | "latePenaltyPct">) {
  return Math.round((c.stakeCents * c.latePenaltyPct) / 100);
}

/** A strike is a missed day, however many tasks were missed on it. */
export function countStrikes(taskDays: Pick<EngineTaskDay, "status" | "localDate">[]): number {
  return new Set(taskDays.filter((r) => r.status === "missed").map((r) => r.localDate)).size;
}

export function effectiveNow(
  c: Pick<EngineChallenge, "clockOffsetMinutes" | "timezone">,
  realNow: Date = new Date(),
): DateTime {
  return DateTime.fromJSDate(realNow).plus({ minutes: c.clockOffsetMinutes }).setZone(c.timezone);
}

export function dateForDay(c: Pick<EngineChallenge, "startDate" | "timezone">, index: number): string {
  return DateTime.fromISO(c.startDate, { zone: c.timezone }).plus({ days: index }).toISODate()!;
}

export function dayIndexAt(c: Pick<EngineChallenge, "startDate" | "timezone">, now: DateTime): number {
  const start = DateTime.fromISO(c.startDate, { zone: c.timezone }).startOf("day");
  const today = now.setZone(c.timezone).startOf("day");
  return Math.round(today.diff(start, "days").days);
}

export function taskAppliesOn(task: Pick<EngineTask, "daysMask">, localDate: string, zone: string) {
  const weekday = DateTime.fromISO(localDate, { zone }).weekday;
  return (task.daysMask & (1 << (weekday - 1))) !== 0;
}

export function deadlineFor(
  c: Pick<EngineChallenge, "timezone">,
  task: Pick<EngineTask, "dueMinutes">,
  localDate: string,
): DateTime {
  return DateTime.fromISO(localDate, { zone: c.timezone }).set({
    hour: Math.floor(task.dueMinutes / 60),
    minute: task.dueMinutes % 60,
    second: 0,
    millisecond: 0,
  });
}

export function endOfDayFor(c: Pick<EngineChallenge, "timezone">, localDate: string): DateTime {
  return DateTime.fromISO(localDate, { zone: c.timezone }).plus({ days: 1 }).startOf("day");
}

export function challengeEndsAt(c: Pick<EngineChallenge, "startDate" | "timezone" | "days">): DateTime {
  return endOfDayFor(c, dateForDay(c, c.days - 1));
}

function byDue(a: EngineTask, b: EngineTask) {
  return a.dueMinutes - b.dueMinutes || a.position - b.position;
}

function rowKey(taskId: string, localDate: string) {
  return `${taskId}|${localDate}`;
}

function indexRows(taskDays: EngineTaskDay[]) {
  return new Map(taskDays.map((r) => [rowKey(r.taskId, r.localDate), r]));
}

/**
 * Works out everything that should have happened to an active bet by `realNow`:
 * excused deadlines, late penalties, missed days (strikes) and what they take, failure and completion.
 * Pure: the caller persists the returned actions in order.
 */
export function evaluateChallenge(
  c: EngineChallenge,
  tasks: EngineTask[],
  taskDays: EngineTaskDay[],
  realNow: Date = new Date(),
): EngineAction[] {
  if (c.status !== "active" || !c.activatedAt) return [];
  const now = effectiveNow(c, realNow);
  const activatedAt = DateTime.fromISO(c.activatedAt);
  const rows = indexRows(taskDays);
  const sorted = [...tasks].sort(byDue);
  const penalty = latePenaltyCents(c);
  const actions: EngineAction[] = [];
  let remaining = c.stakeCents - c.forfeitedCents;
  let strikes = 0;
  const lastIndex = Math.min(dayIndexAt(c, now), c.days - 1);

  for (let d = 0; d <= lastIndex; d++) {
    const date = dateForDay(c, d);
    const endOfDay = endOfDayFor(c, date);
    let missedToday = false;
    for (const task of sorted) {
      if (!taskAppliesOn(task, date, c.timezone)) continue;
      const row = rows.get(rowKey(task.id, date));
      const deadline = deadlineFor(c, task, date);
      if (deadline <= activatedAt) {
        if (!row) actions.push({ type: "excuse", taskId: task.id, localDate: date });
        continue;
      }
      let status = row?.status;
      if (status === "missed" && !missedToday) {
        missedToday = true;
        strikes += 1;
      }
      if (status === "done" || status === "late" || status === "missed" || status === "excused") continue;
      if (!row && now >= deadline) {
        const charged = Math.min(penalty, Math.max(remaining, 0));
        remaining -= charged;
        actions.push({ type: "overdue", taskId: task.id, localDate: date, penaltyCents: charged });
        status = "overdue";
      }
      if (status === "overdue" && now >= endOfDay) {
        if (!missedToday) strikes += 1;
        missedToday = true;
        actions.push({ type: "missed", taskId: task.id, localDate: date, strikes });
      }
    }
    const lost = strikes > c.lifelines && (c.forfeitPlan === "all" || (c.forfeitPlan === "steps" && strikes >= c.lifelines + c.forfeitSteps));
    if (missedToday && !lost && !c.takenDates.includes(date)) {
      const amountCents = Math.min(missedDayCents(c, strikes), Math.max(remaining, 0));
      if (amountCents > 0) {
        remaining -= amountCents;
        actions.push({ type: "take", localDate: date, amountCents, strikes });
      }
    }
    if (c.stakeCents > 0 && remaining <= 0) {
      actions.push({ type: "fail", reason: "drained", remainingCents: 0 });
      return actions;
    }
    if (lost) {
      actions.push({ type: "fail", reason: "strikes", remainingCents: Math.max(remaining, 0) });
      return actions;
    }
  }

  if (now >= challengeEndsAt(c)) {
    actions.push({ type: "complete", remainingCents: Math.max(remaining, 0) });
  }
  return actions;
}

export type CheckInPlan =
  | { ok: true; op: "insert" | "update"; status: "done" | "late"; localDate: string }
  | { ok: false; code: 400 | 409; error: string };

/** Decides whether a check-in is allowed right now. Run evaluateChallenge first. */
export function planCheckIn(
  c: EngineChallenge,
  task: EngineTask,
  taskDays: EngineTaskDay[],
  realNow: Date = new Date(),
): CheckInPlan {
  if (c.status !== "active" || !c.activatedAt) {
    return { ok: false, code: 409, error: "This goal isn't active." };
  }
  const now = effectiveNow(c, realNow);
  const d = dayIndexAt(c, now);
  if (d < 0) return { ok: false, code: 409, error: "Your goal starts tomorrow. Check-ins open on day 1." };
  if (d >= c.days) return { ok: false, code: 409, error: "This goal has ended." };
  const date = dateForDay(c, d);
  if (!taskAppliesOn(task, date, c.timezone)) {
    return { ok: false, code: 409, error: "This task isn't scheduled for today." };
  }
  const deadline = deadlineFor(c, task, date);
  if (deadline <= DateTime.fromISO(c.activatedAt)) {
    return { ok: false, code: 409, error: "You're excused today: this deadline passed before your goal started." };
  }
  const row = indexRows(taskDays).get(rowKey(task.id, date));
  if (row?.status === "done" || row?.status === "late") {
    return { ok: false, code: 409, error: "Already checked in today." };
  }
  if (row?.status === "missed" || row?.status === "excused") {
    return { ok: false, code: 409, error: "This day is closed." };
  }
  if (row?.status === "overdue") return { ok: true, op: "update", status: "late", localDate: date };
  if (now < deadline) return { ok: true, op: "insert", status: "done", localDate: date };
  return { ok: false, code: 409, error: "Your deadline just passed. Refresh and try again." };
}

export function taskStatusOn(
  c: EngineChallenge,
  task: EngineTask,
  localDate: string,
  rows: Map<string, EngineTaskDay>,
  now: DateTime,
): TaskStatus {
  const row = rows.get(rowKey(task.id, localDate));
  if (row) return row.status;
  const deadline = deadlineFor(c, task, localDate);
  if (c.activatedAt && deadline <= DateTime.fromISO(c.activatedAt)) return "excused";
  if (c.status !== "active" || now < deadline) return "upcoming";
  return now >= endOfDayFor(c, localDate) ? "missed" : "overdue";
}

export function computeStreak(
  c: EngineChallenge,
  tasks: EngineTask[],
  taskDays: EngineTaskDay[],
  realNow: Date = new Date(),
): number {
  if (!c.activatedAt) return 0;
  const now = effectiveNow(c, realNow);
  const today = Math.min(dayIndexAt(c, now), c.days - 1);
  if (today < 0) return 0;
  const rows = indexRows(taskDays);
  const activatedAt = DateTime.fromISO(c.activatedAt);

  const dayComplete = (d: number): boolean | null => {
    const date = dateForDay(c, d);
    let required = 0;
    for (const task of tasks) {
      if (!taskAppliesOn(task, date, c.timezone)) continue;
      if (deadlineFor(c, task, date) <= activatedAt) continue;
      required += 1;
      const row = rows.get(rowKey(task.id, date));
      if (!row || (row.status !== "done" && row.status !== "late")) return false;
    }
    return required > 0 ? true : null;
  };

  let streak = 0;
  let d = dayComplete(today) === true ? today : today - 1;
  for (; d >= 0; d--) {
    const result = dayComplete(d);
    if (result === null) continue;
    if (!result) break;
    streak += 1;
  }
  return streak;
}

export type DayState = "upcoming" | "today" | "perfect" | "late" | "missed" | "rest" | "excused";

export interface DayTaskSummary {
  taskId: string;
  kind: TaskKind;
  title: string;
  status: TaskStatus;
  dueAt: string;
  penaltyCents: number;
  checkedInAt: string | null;
}

export interface DaySummary {
  index: number;
  date: string;
  state: DayState;
  tasks: DayTaskSummary[];
}

export interface ChallengeTimeline {
  now: DateTime;
  dayIndex: number;
  days: DaySummary[];
  today: DaySummary | null;
  nextDeadline: { taskId: string; title: string; dueAt: string } | null;
  strikes: number;
  stats: { perfectDays: number; lateCount: number; missedCount: number; doneCount: number; completionRate: number };
}

export function buildTimeline(
  c: EngineChallenge,
  tasks: EngineTask[],
  taskDays: EngineTaskDay[],
  realNow: Date = new Date(),
): ChallengeTimeline {
  const now = effectiveNow(c, realNow);
  const dayIndex = dayIndexAt(c, now);
  const rows = indexRows(taskDays);
  const sorted = [...tasks].sort(byDue);
  const days: DaySummary[] = [];
  let doneCount = 0;
  let lateCount = 0;
  let missedCount = 0;
  let resolvedCount = 0;
  let perfectDays = 0;

  for (let d = 0; d < c.days; d++) {
    const date = dateForDay(c, d);
    const dayTasks: DayTaskSummary[] = [];
    for (const task of sorted) {
      if (!taskAppliesOn(task, date, c.timezone)) continue;
      const row = rows.get(rowKey(task.id, date));
      dayTasks.push({
        taskId: task.id,
        kind: task.kind,
        title: task.title,
        status: taskStatusOn(c, task, date, rows, now),
        dueAt: deadlineFor(c, task, date).toUTC().toISO()!,
        penaltyCents: row?.penaltyCents ?? 0,
        checkedInAt: row?.checkedInAt ?? null,
      });
    }
    const counted = dayTasks.filter((t) => t.status !== "excused");
    let state: DayState;
    if (d > dayIndex) state = "upcoming";
    else if (d === dayIndex && c.status === "active") state = "today";
    else if (dayTasks.length === 0) state = "rest";
    else if (counted.length === 0) state = "excused";
    else if (counted.some((t) => t.status === "missed" || t.status === "overdue")) state = "missed";
    else if (counted.some((t) => t.status === "late")) state = "late";
    else if (counted.every((t) => t.status === "done")) state = "perfect";
    else state = d < dayIndex ? "missed" : "upcoming";

    if (d <= dayIndex) {
      for (const t of counted) {
        if (t.status === "done") doneCount += 1;
        if (t.status === "late") lateCount += 1;
        if (t.status === "missed") missedCount += 1;
        if (t.status !== "upcoming") resolvedCount += 1;
      }
      if (state === "perfect") perfectDays += 1;
    }
    days.push({ index: d, date, state, tasks: dayTasks });
  }

  const today = dayIndex >= 0 && dayIndex < c.days ? days[dayIndex] : null;

  let nextDeadline: ChallengeTimeline["nextDeadline"] = null;
  if (c.status === "active" || c.status === "pending_payment") {
    const from = Math.max(dayIndex, 0);
    for (let d = from; d < Math.min(from + 2, c.days) && !nextDeadline; d++) {
      for (const t of days[d].tasks) {
        if (t.status === "upcoming" && DateTime.fromISO(t.dueAt) > now) {
          nextDeadline = { taskId: t.taskId, title: t.title, dueAt: t.dueAt };
          break;
        }
      }
    }
  }

  const completedSoFar = doneCount + lateCount;
  return {
    now,
    dayIndex,
    days,
    today,
    nextDeadline,
    strikes: countStrikes(taskDays),
    stats: {
      perfectDays,
      lateCount,
      missedCount,
      doneCount,
      completionRate: resolvedCount === 0 ? 1 : completedSoFar / resolvedCount,
    },
  };
}

/** Where to move a demo bet's clock for the "time travel" controls. */
export function timeTravelOffset(
  c: EngineChallenge,
  tasks: EngineTask[],
  taskDays: EngineTaskDay[],
  to: "next_deadline" | "next_day" | "end",
  realNow: Date = new Date(),
): number {
  const now = effectiveNow(c, realNow);
  let target: DateTime;
  if (to === "end") {
    target = challengeEndsAt(c).plus({ minutes: 1 });
  } else if (to === "next_day") {
    const nextMorning = now.plus({ days: 1 }).startOf("day").set({ hour: 7 });
    target = nextMorning;
  } else {
    const timeline = buildTimeline(c, tasks, taskDays, realNow);
    const upcoming = timeline.days
      .flatMap((day) => day.tasks)
      .map((t) => DateTime.fromISO(t.dueAt))
      .filter((due) => due > now)
      .sort((a, b) => a.toMillis() - b.toMillis())[0];
    target = (upcoming ?? challengeEndsAt(c)).plus({ minutes: 1 });
  }
  const deltaMinutes = Math.ceil(target.diff(now, "minutes").minutes);
  return c.clockOffsetMinutes + Math.max(deltaMinutes, 1);
}
