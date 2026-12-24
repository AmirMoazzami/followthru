import { describe, expect, it } from "vitest";
import { wrap } from "@/lib/client/win-card";
import { RANKS, hasPerk, isWin, keptPercent, nextRank, rankFor, scoreOf, type GoalRecord } from "@/lib/reputation";

let n = 0;
const goal = (over: Partial<GoalRecord>): GoalRecord => ({
  id: `g${++n}`, title: "Run", why: "", days: 7, result: "won", keptDays: 7, onTime: 7, due: 7, longestStreak: 7,
  startedOn: "2026-01-01", endedAt: `2026-01-${String(n).padStart(2, "0")}T00:00:00.000Z`, practice: false, onProfile: false, ...over,
});
const at = (won: number, keptDays: number) => rankFor({ won, keptDays }).id;

describe("the score", () => {
  it("counts wins against losses, and kept days only from wins", () => {
    const score = scoreOf([
      goal({}),
      goal({ result: "lost", keptDays: 5, onTime: 5, due: 9, longestStreak: 12 }),
      goal({ result: null, endedAt: null, keptDays: 3, onTime: 3, due: 4, longestStreak: 3 }),
    ]);
    expect(score).toEqual({ won: 1, lost: 1, onTime: 15, due: 20, longestStreak: 12, keptDays: 7, comebacks: 0 });
    expect(keptPercent(score)).toBe(75);
  });

  it("gives a comeback for a win right after a loss, whatever order they come in", () => {
    const [a, b, c, d, e] = [goal({ result: "lost" }), goal({}), goal({}), goal({ result: "lost" }), goal({})];
    expect(scoreOf([e, c, a, d, b]).comebacks).toBe(2);
    expect(scoreOf([goal({}), goal({ result: "lost" })]).comebacks).toBe(0);
    // A goal that is still running doesn't stand between a loss and the win after it.
    expect(scoreOf([goal({ result: "lost" }), goal({ result: null, endedAt: null }), goal({})]).comebacks).toBe(1);
  });

  it("starts at nothing, and never rounds up to a perfect 100", () => {
    const none = scoreOf([]);
    expect(none).toEqual({ won: 0, lost: 0, onTime: 0, due: 0, longestStreak: 0, keptDays: 0, comebacks: 0 });
    expect(keptPercent(none)).toBeNull();
    expect(keptPercent({ onTime: 999, due: 1000 })).toBe(99);
    expect(keptPercent({ onTime: 5, due: 5 })).toBe(100);
  });

  it("needs half of the tasks for a win", () => {
    expect(isWin("completed", 5, 10)).toBe(true);
    expect(isWin("completed", 4, 10)).toBe(false);
    expect(isWin("completed", 0, 0)).toBe(false);
    expect(isWin("failed", 10, 10)).toBe(false);
  });
});

describe("the ranks", () => {
  it("go up at their thresholds", () => {
    expect(at(0, 0)).toBe("starter");
    expect(at(1, 0)).toBe("contender");
    expect([at(4, 29), at(4, 30)]).toEqual(["contender", "word_keeper"]);
    expect([at(4, 89), at(4, 90)]).toEqual(["word_keeper", "unshaken"]);
    expect([at(9, 199), at(9, 200), at(99, 5000)]).toEqual(["unshaken", "living_proof", "living_proof"]);
  });

  it("say what comes next, until there is nothing left to reach", () => {
    expect(nextRank({ won: 0, keptDays: 0 })?.id).toBe("contender");
    expect(nextRank({ won: 1, keptDays: 6 })?.id).toBe("word_keeper");
    expect(nextRank({ won: 9, keptDays: 200 })).toBeNull();
  });

  it("keep every perk on the way up, and never drop for a loss", () => {
    const perks = RANKS.flatMap((r) => r.perk ?? []);
    expect(perks.filter((p) => hasPerk({ won: 1, keptDays: 90 }, p))).toEqual(["coach", "themes", "lifeline"]);
    expect(perks.filter((p) => hasPerk({ won: 0, keptDays: 0 }, p))).toEqual([]);
    const wins = [goal({ days: 30, keptDays: 30 })];
    const losses = Array.from({ length: 6 }, () => goal({ result: "lost" }));
    expect(rankFor(scoreOf([...wins, ...losses])).id).toBe(rankFor(scoreOf(wins)).id);
  });
});

describe("words on the card", () => {
  const measure = (s: string) => [...s].length;
  it("break between words, and inside one that is too long", () => {
    expect(wrap("I want to feel strong", 9, measure)).toEqual(["I want to", "feel", "strong"]);
    expect(wrap("abcdefghij  k", 4, measure)).toEqual(["abcd", "efgh", "ij k"]);
    expect(wrap("  ", 4, measure)).toEqual([]);
  });
});
