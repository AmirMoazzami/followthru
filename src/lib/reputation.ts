/**
 * "You vs. you": the score, the ranks and what they unlock.
 * Everything here comes from promises kept and days. A deposit never plays a part.
 */

export interface GoalRecord {
  id: string;
  title: string;
  /** What they wrote on day 1. */
  why: string;
  days: number;
  /** Null while it runs, or when there was nothing to win or lose. */
  result: "won" | "lost" | null;
  /** Days on which everything was done on time. */
  keptDays: number;
  onTime: number;
  due: number;
  longestStreak: number;
  startedOn: string;
  endedAt: string | null;
  /** Sample or test money. It never counts for others. */
  practice: boolean;
  onProfile: boolean;
}

export interface Score {
  won: number;
  lost: number;
  onTime: number;
  due: number;
  longestStreak: number;
  /** Only from goals that were won. */
  keptDays: number;
  /** Wins that came right after a loss. */
  comebacks: number;
}

export type RankId = "starter" | "contender" | "word_keeper" | "unshaken" | "living_proof";
export type Perk = "coach" | "themes" | "lifeline" | "gold";

export interface Rank {
  id: RankId;
  name: string;
  wins: number;
  keptDays: number;
  /** What it takes, in a few words. */
  needs: string;
  perk: Perk | null;
  gives: string | null;
}

export const EXTRA_LIFELINES = 4;
export const EXTRA_LIFELINE_MIN_DAYS = 14;

/** From the first to the last. */
export const RANKS: Rank[] = [
  { id: "starter", name: "Starter", wins: 0, keptDays: 0, needs: "Where everyone begins", perk: null, gives: null },
  { id: "contender", name: "Contender", wins: 1, keptDays: 0, needs: "Your first win", perk: "coach", gives: "Your coach brings up your past wins" },
  { id: "word_keeper", name: "Word Keeper", wins: 1, keptDays: 30, needs: "30 kept days", perk: "themes", gives: "Color themes for the app, your cards and your page" },
  { id: "unshaken", name: "Unshaken", wins: 1, keptDays: 90, needs: "90 kept days", perk: "lifeline", gives: `A 4th lifeline on goals of ${EXTRA_LIFELINE_MIN_DAYS} days or more` },
  { id: "living_proof", name: "Living Proof", wins: 1, keptDays: 200, needs: "200 kept days", perk: "gold", gives: "Gold cards" },
];

/** A goal that only ran out its days isn't a win: at least half of what was promised has to be done. */
export function isWin(status: string, done: number, due: number): boolean {
  return status === "completed" && due > 0 && done * 2 >= due;
}

export function scoreOf(goals: GoalRecord[]): Score {
  const ended = goals.filter((g) => g.result !== null).sort((a, b) => (a.endedAt ?? "").localeCompare(b.endedAt ?? ""));
  const won = ended.filter((g) => g.result === "won");
  const sum = (list: GoalRecord[], of: (g: GoalRecord) => number) => list.reduce((total, g) => total + of(g), 0);
  return {
    won: won.length,
    lost: ended.length - won.length,
    onTime: sum(goals, (g) => g.onTime),
    due: sum(goals, (g) => g.due),
    longestStreak: Math.max(0, ...goals.map((g) => g.longestStreak)),
    keptDays: sum(won, (g) => g.keptDays),
    comebacks: ended.filter((g, i) => g.result === "won" && ended[i - 1]?.result === "lost").length,
  };
}

const reached = (rank: Rank, score: Pick<Score, "won" | "keptDays">) => score.won >= rank.wins && score.keptDays >= rank.keptDays;

export function rankFor(score: Pick<Score, "won" | "keptDays">): Rank {
  return RANKS.filter((r) => reached(r, score)).at(-1) ?? RANKS[0];
}

export function nextRank(score: Pick<Score, "won" | "keptDays">): Rank | null {
  return RANKS.find((r) => !reached(r, score)) ?? null;
}

export function hasPerk(score: Pick<Score, "won" | "keptDays">, perk: Perk): boolean {
  return RANKS.some((r) => r.perk === perk && reached(r, score));
}

export function rankById(id: RankId): Rank {
  return RANKS.find((r) => r.id === id) ?? RANKS[0];
}

/** Whole percent, and never 100 while something was late or missed. */
export function keptPercent({ onTime, due }: Pick<Score, "onTime" | "due">): number | null {
  return due === 0 ? null : Math.floor((onTime / due) * 100);
}

export const THEMES = [
  { id: "volt", name: "Volt", color: "#c6f135", ink: "#456f0a" },
  { id: "tide", name: "Tide", color: "#6cc7ff", ink: "#075985" },
  { id: "orchid", name: "Orchid", color: "#cfa6ff", ink: "#6b21a8" },
  { id: "rose", name: "Rose", color: "#ff9fc6", ink: "#9d174d" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export function themeById(id: string): (typeof THEMES)[number] {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
