import { formatMoney, plural } from "./format";

/** How the deposit goes once the free missed days are used up. */
export type ForfeitPlan = "all" | "steps" | "daily";

export interface ForfeitRules {
  stakeCents: number;
  /** Missed days that cost nothing. */
  lifelines: number;
  forfeitPlan: ForfeitPlan;
  forfeitSteps: number;
  forfeitPct: number;
}

/** What missed day number `strikes` costs, before looking at how much is left. */
export function missedDayCents(
  c: ForfeitRules,
  strikes: number,
): number {
  const step = strikes - c.lifelines;
  if (step <= 0) return 0;
  if (c.forfeitPlan === "all") return c.stakeCents;
  if (c.forfeitPlan === "daily") return Math.round((c.stakeCents * c.forfeitPct) / 100);
  if (step >= c.forfeitSteps) return c.stakeCents;
  const upTo = (n: number) => Math.round((c.stakeCents * n) / c.forfeitSteps);
  return upTo(step) - upTo(step - 1);
}

/** The agreed rule in one sentence, the same on every screen and for the coach. */
export function forfeitRule(c: ForfeitRules): string {
  const after = c.lifelines === 0 ? "The first missed day" : `After ${plural(c.lifelines, "lifeline")}, one more missed day`;
  if (c.forfeitPlan === "all") return `${after} takes everything that's left and ends the goal.`;
  const each = c.lifelines === 0 ? "Each missed day" : `After ${plural(c.lifelines, "lifeline")}, each missed day`;
  if (c.forfeitPlan === "steps") {
    return `${each} takes one of ${c.forfeitSteps} steps, about ${formatMoney(Math.round(c.stakeCents / c.forfeitSteps))}, with a warning before the next. The last step ends the goal.`;
  }
  return `${each} takes ${c.forfeitPct}% of your deposit, ${formatMoney(Math.round((c.stakeCents * c.forfeitPct) / 100))}. The goal goes on until the end or until nothing is left.`;
}
