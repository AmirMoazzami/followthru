import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { computeStreak, countsAsDone, effectiveNow } from "@/lib/engine";
import {
  EXTRA_LIFELINE_MIN_DAYS,
  THEMES,
  hasPerk,
  isWin,
  rankFor,
  scoreOf,
  themeById,
  type GoalRecord,
  type ThemeId,
} from "@/lib/reputation";
import { LIFELINE_OPTIONS } from "@/lib/catalog";
import { plural } from "@/lib/format";
import type { ProfileView, PublicProfileView, WinView } from "@/lib/types";
import { loadLiveBundles, loadUserBundles, type Bundle, type Challenge } from "./challenges";
import { stripeLive } from "./config";
import { sql } from "./db";
import { HttpError } from "./http";
import { rateLimit } from "./rate-limit";

export const profilePatch = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Choose a name first")
      .max(40)
      // Letters of any language. No signs that would make it look like a link or an address.
      .regex(/^[\p{L}\p{M}\p{N} .'’-]+$/u, "Use letters, numbers and spaces"),
    theme: z.enum(THEMES.map((t) => t.id) as [ThemeId, ...ThemeId[]]),
    public: z.boolean(),
  })
  .partial();
export const winPatch = z.object({ show: z.boolean() });

/** Only a deposit that Stripe took in live mode. Demo and test money are for practice. */
const isReal = (c: Challenge) => c.paymentMode === "stripe" && c.paymentLive === true;

/** What one goal says about its owner, from its check-ins alone. */
export function goalRecord({ challenge: c, tasks, taskDays }: Bundle, now = new Date()): GoalRecord {
  const rows = taskDays.filter((r) => r.status !== "excused");
  const onTime = rows.filter((r) => r.status === "done").length;
  const done = rows.filter((r) => countsAsDone(r.status)).length;
  const byDate = new Map<string, typeof rows>();
  for (const row of rows) byDate.set(row.localDate, [...(byDate.get(row.localDate) ?? []), row]);

  // The last day of a goal that stopped halfway may have tasks nobody got to, and those leave no row.
  const stoppedAt = c.status === "completed" ? null : c.endedAt ? new Date(c.endedAt) : now;
  const cutoff = stoppedAt && effectiveNow(c, stoppedAt).toISODate()!;
  let run = 0;
  let longest = c.status === "active" ? computeStreak(c, tasks, taskDays, now) : 0;
  for (const date of [...byDate.keys()].sort()) {
    if (cutoff && date >= cutoff) break;
    run = byDate.get(date)!.every((r) => countsAsDone(r.status)) ? run + 1 : 0;
    longest = Math.max(longest, run);
  }

  const won = isWin(c.status, done, rows.length);
  // When the bank gave the deposit back, finishing the goal had nothing riding on it.
  const settled = c.disputeStatus === null || c.disputeStatus === "won";
  const lost = c.status === "failed" || c.status === "quit" || (c.status === "completed" && !won && rows.length > 0);
  return {
    id: c.id,
    title: c.title,
    why: c.why,
    days: c.days,
    result: won ? (settled ? "won" : null) : lost ? "lost" : null,
    keptDays: [...byDate.values()].filter((day) => day.every((r) => r.status === "done")).length,
    onTime,
    due: rows.length,
    longestStreak: longest,
    startedOn: c.startDate,
    endedAt: c.endedAt,
    practice: !isReal(c),
    onProfile: c.onProfile,
  };
}

const COUNTED = ["active", "completed", "failed", "quit"] as const;

async function goalRecords(userId: string, now: Date): Promise<GoalRecord[]> {
  return (await loadUserBundles(userId, [...COUNTED])).map((b) => goalRecord(b, now));
}

/** Once someone can make real deposits, only those count. Until then they practice. */
async function ownRecords(userId: string, now: Date): Promise<{ practice: boolean; goals: GoalRecord[] }> {
  const [[user], goals] = await Promise.all([sql<{ provider: string }>("select provider from users where id = $1", [userId]), goalRecords(userId, now)]);
  const practice = !stripeLive() || user?.provider === "demo";
  return { practice, goals: practice ? goals : goals.filter((g) => !g.practice) };
}

function winsIn(goals: GoalRecord[]): WinView[] {
  return goals
    .filter((g) => g.result === "won")
    .sort((a, b) => (b.endedAt ?? "").localeCompare(a.endedAt ?? ""))
    .map(({ id, title, why, days, onTime, due, startedOn, practice, onProfile }) => ({ id, title, why, days, onTime, due, startedOn, practice, onProfile }));
}

interface ProfileRow {
  user_id: string;
  display_name: string;
  theme: string;
  slug: string | null;
  public: boolean;
}

async function profileRow(userId: string): Promise<ProfileRow | undefined> {
  return (await sql<ProfileRow>("select * from profiles where user_id = $1", [userId]))[0];
}

export async function themeOf(userId: string): Promise<ThemeId> {
  return themeById((await profileRow(userId))?.theme ?? "").id;
}

export async function profileView(userId: string, now = new Date()): Promise<ProfileView> {
  await loadLiveBundles(userId, now);
  const [row, { practice, goals }] = await Promise.all([profileRow(userId), ownRecords(userId, now)]);
  return {
    name: row?.display_name ?? "",
    theme: themeById(row?.theme ?? "").id,
    public: row?.public ?? false,
    path: row?.public && row.slug ? `/p/${row.slug}` : null,
    practice,
    score: scoreOf(goals),
    wins: winsIn(goals),
  };
}

export async function updateProfile(userId: string, patch: z.infer<typeof profilePatch>, now = new Date()): Promise<ProfileView> {
  await rateLimit(`profile:${userId}`, 60, 3600);
  if (patch.theme && patch.theme !== THEMES[0].id && !hasPerk(scoreOf((await ownRecords(userId, now)).goals), "themes")) {
    throw new HttpError(403, "Themes open up at Word Keeper.");
  }
  if (patch.public && !patch.name && !(await profileRow(userId))?.display_name) throw new HttpError(400, "Choose a name first");
  await sql(
    `insert into profiles as p (user_id, display_name, theme, public, slug)
     values ($1, coalesce($2::text, ''), coalesce($3::text, 'volt'), coalesce($4::boolean, false), case when $4::boolean then $5::text end)
     on conflict (user_id) do update
       set display_name = coalesce($2::text, p.display_name), theme = coalesce($3::text, p.theme), public = coalesce($4::boolean, p.public),
           slug = coalesce(p.slug, case when $4::boolean then $5::text end)`,
    [userId, patch.name ?? null, patch.theme ?? null, patch.public ?? null, randomBytes(9).toString("base64url")],
  );
  return profileView(userId, now);
}

/** Puts one won goal on the public page, or takes it off. */
export async function showWin(userId: string, goalId: string, show: boolean, now = new Date()): Promise<ProfileView> {
  const goal = (await goalRecords(userId, now)).find((g) => g.id === goalId);
  if (!goal) throw new HttpError(404, "Goal not found.");
  if (show && goal.practice) throw new HttpError(409, "Practice goals don't go on your page.");
  if (show && goal.result !== "won") throw new HttpError(409, "Only goals you won can go on your page.");
  await sql("update challenges set on_profile = $3 where id = $1 and user_id = $2", [goalId, userId, show]);
  return profileView(userId, now);
}

/** What anyone with the link sees. Null when there is no such page, or it is off. */
export async function publicProfile(slug: string, now = new Date()): Promise<PublicProfileView | null> {
  if (!/^[\w-]{6,40}$/.test(slug)) return null;
  const [row] = await sql<ProfileRow>("select * from profiles where slug = $1 and public", [slug]);
  if (!row) return null;
  const goals = (await goalRecords(row.user_id, now)).filter((g) => !g.practice);
  return {
    name: row.display_name,
    theme: themeById(row.theme).id,
    score: scoreOf(goals),
    wins: winsIn(goals)
      .filter((g) => g.onProfile)
      .map(({ id, title, why, days, onTime, due }) => ({ id, title, why, days, onTime, due })),
  };
}

/** More lifelines than usual have to be earned, and need a goal long enough to still mean something. */
export async function assertLifelines(userId: string, { lifelines, days }: { lifelines: number; days: number }, now = new Date()): Promise<void> {
  if (LIFELINE_OPTIONS.includes(lifelines)) return;
  if (days < EXTRA_LIFELINE_MIN_DAYS) throw new HttpError(400, `A 4th lifeline needs a goal of ${EXTRA_LIFELINE_MIN_DAYS} days or more.`);
  if (!hasPerk(scoreOf((await ownRecords(userId, now)).goals), "lifeline")) throw new HttpError(403, "A 4th lifeline opens up at Unshaken.");
}

export interface CoachRecord {
  text: string;
  lastWin: { title: string; days: number };
}

/** Past wins, for a coach who remembers them. Null until there is one. */
export async function coachRecord(userId: string, now = new Date()): Promise<CoachRecord | null> {
  const { practice, goals } = await ownRecords(userId, now);
  const score = scoreOf(goals);
  const wins = winsIn(goals);
  if (!hasPerk(score, "coach") || wins.length === 0) return null;
  const list = wins.slice(0, 5).map((w) => `"${w.title}" (${plural(w.days, "day")}, ${w.onTime} of ${w.due} tasks on time${w.why ? `, their reason on day 1: ${w.why}` : ""})`);
  return {
    text:
      `Their record against themselves${practice ? ", from practice goals" : ""}: ${score.won} won, ${score.lost} lost, longest streak ${plural(score.longestStreak, "day")}. ` +
      `Rank: ${rankFor(score).name}. Goals they won, latest first: ${list.join("; ")}.`,
    lastWin: { title: wins[0].title, days: wins[0].days },
  };
}
