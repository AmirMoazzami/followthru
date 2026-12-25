import { describe, expect, it } from "vitest";
import {
  buildTimeline,
  computeStreak,
  deadlineFor,
  evaluateChallenge,
  planCheckIn,
  splitForfeit,
  timeTravelOffset,
  type EngineChallenge,
  type EngineTask,
  type EngineTaskDay,
} from "@/lib/engine";
import { DateTime } from "luxon";

const TZ = "America/Los_Angeles";

function at(local: string): Date {
  return DateTime.fromISO(local, { zone: TZ }).toJSDate();
}

function challenge(overrides: Partial<EngineChallenge> = {}): EngineChallenge {
  return {
    id: "ch_1",
    status: "active",
    timezone: TZ,
    startDate: "2026-12-01",
    days: 3,
    stakeCents: 10_000,
    latePenaltyPct: 5,
    lifelines: 1,
    forfeitedCents: 0,
    forfeitPlan: "all",
    forfeitSteps: 3,
    forfeitPct: 10,
    takenDates: [],
    activatedAt: DateTime.fromISO("2026-11-30T20:00", { zone: TZ }).toUTC().toISO(),
    clockOffsetMinutes: 0,
    ...overrides,
  };
}

const run: EngineTask = {
  id: "tk_run",
  kind: "task",
  title: "Run 3 km",
  dueMinutes: 7 * 60 + 30,
  daysMask: 127,
  remindMinutes: 30,
  position: 0,
};

function done(taskId: string, localDate: string, status: EngineTaskDay["status"] = "done"): EngineTaskDay {
  return { taskId, localDate, status, checkedInAt: null, penaltyCents: 0 };
}

describe("splitForfeit", () => {
  it("sends 70% to charity and keeps 30%", () => {
    expect(splitForfeit(10_000)).toEqual({ charityCents: 7_000, platformCents: 3_000 });
  });
  it("never loses a cent to rounding", () => {
    const { charityCents, platformCents } = splitForfeit(333);
    expect(charityCents + platformCents).toBe(333);
    expect(platformCents).toBe(100);
  });
});

describe("evaluateChallenge", () => {
  it("does nothing before the first deadline", () => {
    expect(evaluateChallenge(challenge(), [run], [], at("2026-12-01T07:29"))).toEqual([]);
  });

  it("takes the late penalty the minute a deadline passes", () => {
    const actions = evaluateChallenge(challenge(), [run], [], at("2026-12-01T07:31"));
    expect(actions).toEqual([{ type: "overdue", taskId: "tk_run", localDate: "2026-12-01", penaltyCents: 500 }]);
  });

  it("charges nothing when the late penalty is off", () => {
    const actions = evaluateChallenge(challenge({ latePenaltyPct: 0 }), [run], [], at("2026-12-01T08:00"));
    expect(actions).toEqual([{ type: "overdue", taskId: "tk_run", localDate: "2026-12-01", penaltyCents: 0 }]);
  });

  it("turns an overdue task into a strike at midnight and keeps going while lifelines remain", () => {
    const actions = evaluateChallenge(challenge(), [run], [], at("2026-12-02T06:00"));
    expect(actions).toEqual([
      { type: "overdue", taskId: "tk_run", localDate: "2026-12-01", penaltyCents: 500 },
      { type: "missed", taskId: "tk_run", localDate: "2026-12-01", strikes: 1 },
    ]);
  });

  it("fails the bet when strikes exceed lifelines and forfeits what is left", () => {
    const rows = [{ ...done("tk_run", "2026-12-01", "missed"), penaltyCents: 500 }];
    const actions = evaluateChallenge(challenge({ forfeitedCents: 500 }), [run], rows, at("2026-12-03T00:30"));
    expect(actions.at(-1)).toEqual({ type: "fail", reason: "strikes", remainingCents: 9_000 });
  });

  it("excuses deadlines that passed before the bet was activated", () => {
    const c = challenge({
      activatedAt: DateTime.fromISO("2026-12-01T09:00", { zone: TZ }).toUTC().toISO(),
    });
    const actions = evaluateChallenge(c, [run], [], at("2026-12-01T10:00"));
    expect(actions).toEqual([{ type: "excuse", taskId: "tk_run", localDate: "2026-12-01" }]);
  });

  it("completes and refunds everything when every task was done", () => {
    const rows = ["2026-12-01", "2026-12-02", "2026-12-03"].map((d) => done("tk_run", d));
    const actions = evaluateChallenge(challenge(), [run], rows, at("2026-12-04T00:01"));
    expect(actions).toEqual([{ type: "complete", remainingCents: 10_000 }]);
  });

  it("fails as drained when late penalties eat the whole stake", () => {
    const c = challenge({ days: 30, latePenaltyPct: 10, lifelines: 3 });
    const rows: EngineTaskDay[] = [];
    for (let d = 0; d < 9; d++) {
      const date = DateTime.fromISO("2026-12-01").plus({ days: d }).toISODate()!;
      rows.push({ ...done("tk_run", date, "late"), penaltyCents: 1_000 });
    }
    const actions = evaluateChallenge({ ...c, forfeitedCents: 9_000 }, [run], rows, at("2026-12-10T08:00"));
    expect(actions).toEqual([
      { type: "overdue", taskId: "tk_run", localDate: "2026-12-10", penaltyCents: 1_000 },
      { type: "fail", reason: "drained", remainingCents: 0 },
    ]);
  });

  it("skips days a task is not scheduled on", () => {
    const weekdaysOnly: EngineTask = { ...run, daysMask: 0b0011111 };
    // 2026-12-05 is a Saturday.
    const c = challenge({ startDate: "2026-12-05", days: 2 });
    expect(evaluateChallenge(c, [weekdaysOnly], [], at("2026-12-05T23:00"))).toEqual([]);
  });

  it("ignores bets that are not active", () => {
    expect(evaluateChallenge(challenge({ status: "quit" }), [run], [], at("2026-12-02T08:00"))).toEqual([]);
  });
});

describe("how the deposit is taken", () => {
  const coach: EngineTask = { ...run, id: "tk_coach", kind: "coach", title: "Coach", dueMinutes: 21 * 60 };
  const missAll = (c: EngineChallenge, until: string) =>
    evaluateChallenge(c, [run], [], at(until)).flatMap((a) =>
      a.type === "take" ? [`${a.localDate.slice(8)} ${a.amountCents}`] : a.type === "fail" || a.type === "complete" ? [`${a.type} ${a.remainingCents}`] : [],
    );
  const base = { latePenaltyPct: 0, days: 10 };

  it("counts a missed day once, however many tasks were missed", () => {
    const actions = evaluateChallenge(challenge(base), [run, coach], [], at("2026-12-02T06:00"));
    expect(actions.filter((a) => a.type === "missed").map((a) => a.strikes)).toEqual([1, 1]);
    expect(actions.some((a) => a.type === "fail")).toBe(false);
  });

  it("takes it in steps after the lifelines, and the last step ends the goal with every cent", () => {
    const c = challenge({ ...base, forfeitPlan: "steps", forfeitSteps: 3 });
    expect(missAll(c, "2026-12-02T06:00")).toEqual([]);
    expect(missAll(c, "2026-12-08T06:00")).toEqual(["02 3333", "03 3334", "fail 3333"]);
  });

  it("takes a share for every missed day and refunds the rest at the end", () => {
    const c = challenge({ ...base, days: 4, lifelines: 0, forfeitPlan: "daily", forfeitPct: 20 });
    expect(missAll(c, "2026-12-05T00:01")).toEqual(["01 2000", "02 2000", "03 2000", "04 2000", "complete 2000"]);
    expect(missAll({ ...c, days: 10 }, "2026-12-09T06:00").at(-1)).toBe("fail 0");
  });

  it("never takes the same day twice", () => {
    const rows = [done("tk_run", "2026-12-01", "missed")];
    const c = challenge({ ...base, lifelines: 0, forfeitPlan: "daily", takenDates: ["2026-12-01"], forfeitedCents: 1_000 });
    expect(evaluateChallenge(c, [run], rows, at("2026-12-02T06:00"))).toEqual([]);
  });
});

describe("planCheckIn", () => {
  it("records an on-time check-in before the deadline", () => {
    expect(planCheckIn(challenge(), run, [], at("2026-12-01T07:00"))).toEqual({
      ok: true,
      op: "insert",
      status: "done",
      localDate: "2026-12-01",
    });
  });

  it("turns an overdue task into a late check-in", () => {
    const rows = [done("tk_run", "2026-12-01", "overdue")];
    expect(planCheckIn(challenge(), run, rows, at("2026-12-01T09:00"))).toMatchObject({
      ok: true,
      op: "update",
      status: "late",
    });
  });

  it("rejects a second check-in on the same day", () => {
    const rows = [done("tk_run", "2026-12-01")];
    expect(planCheckIn(challenge(), run, rows, at("2026-12-01T07:10"))).toMatchObject({ ok: false, code: 409 });
  });

  it("rejects check-ins before the bet starts", () => {
    expect(planCheckIn(challenge(), run, [], at("2026-11-30T21:00"))).toMatchObject({ ok: false, code: 409 });
  });
});

describe("computeStreak", () => {
  it("counts consecutive completed days and does not break on an unfinished today", () => {
    const c = challenge({ days: 10 });
    const rows = ["2026-12-01", "2026-12-02", "2026-12-03"].map((d) => done("tk_run", d));
    expect(computeStreak(c, [run], rows, at("2026-12-04T06:00"))).toBe(3);
    expect(computeStreak(c, [run], [...rows, done("tk_run", "2026-12-04")], at("2026-12-04T07:00"))).toBe(4);
  });

  it("resets after a missed day", () => {
    const c = challenge({ days: 10 });
    const rows = [done("tk_run", "2026-12-01"), done("tk_run", "2026-12-02", "missed"), done("tk_run", "2026-12-03")];
    expect(computeStreak(c, [run], rows, at("2026-12-04T06:00"))).toBe(1);
  });
});

describe("time handling", () => {
  it("keeps the wall-clock deadline across the DST change", () => {
    const due = deadlineFor({ timezone: TZ }, run, "2026-11-01");
    expect(due.toUTC().toISO()).toBe("2026-11-01T15:30:00.000Z");
    const dueBefore = deadlineFor({ timezone: TZ }, run, "2026-10-31");
    expect(dueBefore.toUTC().toISO()).toBe("2026-10-31T14:30:00.000Z");
  });

  it("builds a timeline with today's tasks and the next deadline", () => {
    const timeline = buildTimeline(challenge(), [run], [], at("2026-12-01T06:00"));
    expect(timeline.dayIndex).toBe(0);
    expect(timeline.today?.tasks[0].status).toBe("upcoming");
    expect(timeline.nextDeadline?.dueAt).toBe("2026-12-01T15:30:00.000Z");
  });

  it("time travel to the next deadline lands just after it", () => {
    const c = challenge();
    const now = at("2026-12-01T06:00");
    const offset = timeTravelOffset(c, [run], [], "next_deadline", now);
    expect(offset).toBe(91);
    const actions = evaluateChallenge({ ...c, clockOffsetMinutes: offset }, [run], [], now);
    expect(actions[0]).toMatchObject({ type: "overdue", penaltyCents: 500 });
  });
});
