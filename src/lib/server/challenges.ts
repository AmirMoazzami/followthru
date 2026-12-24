import "server-only";
import { DateTime } from "luxon";
import {
  COACH_TASK_TITLE,
  MAX_ACTIVE_BETS,
  charityById,
  templateById,
  DEFAULT_COACH_DUE_MINUTES,
  DEFAULT_FORFEIT_PCT,
  DEFAULT_FORFEIT_STEPS,
} from "@/lib/catalog";
import {
  ALL_DAYS_MASK,
  buildTimeline,
  challengeEndsAt,
  computeStreak,
  dateForDay,
  effectiveNow,
  evaluateChallenge,
  latePenaltyCents,
  planCheckIn,
  splitForfeit,
  timeTravelOffset,
  type ChallengeStatus,
  type EngineChallenge,
  type EngineTask,
  type EngineTaskDay,
  type ForfeitPlan,
} from "@/lib/engine";
import { missedDayCents } from "@/lib/forfeit";
import { formatMinutes, formatMoney, plural } from "@/lib/format";
import type { ChallengeView, LedgerEntryView, UserStats } from "@/lib/types";
import type { User } from "./auth";
import { stripeEnabled, stripeLive } from "./config";
import { iso, sql, transaction, type Query } from "./db";
import { HttpError } from "./http";
import { newId, newToken } from "./ids";
import { deliverLater, insertNotification, type NewNotification } from "./notify";
import { refundStake } from "./stripe";

export interface Challenge extends EngineChallenge {
  userId: string;
  title: string;
  why: string;
  category: string;
  startOption: "today" | "tomorrow";
  currency: string;
  charityId: string;
  paymentMode: "demo" | "stripe";
  paymentStatus: string;
  stripePaymentIntentId: string | null;
  /** False for a payment made with Stripe's test keys. */
  paymentLive: boolean | null;
  disputeStatus: "open" | "won" | "lost" | null;
  refundedCents: number;
  source: string;
  /** Can't be quit once the deposit is in. Chosen at the start and never changed. */
  rigid: boolean;
  /** Its owner shows it on their public page. */
  onProfile: boolean;
  calendarToken: string | null;
  createdAt: string;
  endedAt: string | null;
  endReason: string | null;
}

export interface Bundle {
  challenge: Challenge;
  tasks: EngineTask[];
  taskDays: EngineTaskDay[];
}

type Row = Record<string, unknown>;

function mapChallenge(r: Row): Challenge {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    title: String(r.title),
    why: String(r.why ?? ""),
    category: String(r.category),
    status: r.status as ChallengeStatus,
    timezone: String(r.timezone),
    startOption: r.start_option === "today" ? "today" : "tomorrow",
    startDate: String(r.start_date),
    days: Number(r.days),
    stakeCents: Number(r.stake_cents),
    currency: String(r.currency),
    latePenaltyPct: Number(r.late_penalty_pct),
    lifelines: Number(r.lifelines),
    charityId: String(r.charity_id),
    paymentMode: r.payment_mode === "stripe" ? "stripe" : "demo",
    paymentStatus: String(r.payment_status),
    stripePaymentIntentId: (r.stripe_payment_intent_id as string | null) ?? null,
    paymentLive: (r.payment_live as boolean | null) ?? null,
    disputeStatus: (r.dispute_status as Challenge["disputeStatus"]) ?? null,
    forfeitedCents: Number(r.forfeited_cents),
    forfeitPlan: r.forfeit_plan === "steps" || r.forfeit_plan === "daily" ? r.forfeit_plan : "all",
    forfeitSteps: Number(r.forfeit_steps),
    forfeitPct: Number(r.forfeit_pct),
    takenDates: [],
    rigid: r.rigid === true,
    onProfile: r.on_profile === true,
    refundedCents: Number(r.refunded_cents),
    clockOffsetMinutes: Number(r.clock_offset_minutes),
    source: String(r.source),
    calendarToken: (r.calendar_token as string | null) ?? null,
    createdAt: iso(r.created_at)!,
    activatedAt: iso(r.activated_at),
    endedAt: iso(r.ended_at),
    endReason: (r.end_reason as string | null) ?? null,
  };
}

function mapTask(r: Row): EngineTask {
  return {
    id: String(r.id),
    kind: r.kind === "coach" ? "coach" : "task",
    title: String(r.title),
    dueMinutes: Number(r.due_minutes),
    daysMask: Number(r.days_mask),
    remindMinutes: Number(r.remind_minutes),
    position: Number(r.position),
  };
}

function mapTaskDay(r: Row): EngineTaskDay {
  return {
    taskId: String(r.task_id),
    localDate: String(r.local_date),
    status: r.status as EngineTaskDay["status"],
    checkedInAt: iso(r.checked_in_at),
    penaltyCents: Number(r.penalty_cents),
  };
}

async function loadBundles(challengeRows: Row[], q: Query = sql): Promise<Bundle[]> {
  if (challengeRows.length === 0) return [];
  const ids = challengeRows.map((r) => String(r.id));
  const [taskRows, dayRows, takes] = await Promise.all([
    q("select * from tasks where challenge_id = any($1::text[]) order by position", [ids]),
    q("select * from task_days where challenge_id = any($1::text[])", [ids]),
    q("select challenge_id, local_date from missed_day_takes where challenge_id = any($1::text[])", [ids]),
  ]);
  return challengeRows.map((r) => {
    const id = String(r.id);
    return {
      challenge: { ...mapChallenge(r), takenDates: takes.filter((t) => t.challenge_id === id).map((t) => String(t.local_date)) },
      tasks: taskRows.filter((t) => t.challenge_id === id).map(mapTask),
      taskDays: dayRows.filter((d) => d.challenge_id === id).map(mapTaskDay),
    };
  });
}

export async function loadBundle(id: string): Promise<Bundle | null> {
  const rows = await sql("select * from challenges where id = $1", [id]);
  return (await loadBundles(rows))[0] ?? null;
}

export async function loadOwnedBundle(userId: string, id: string): Promise<Bundle> {
  const bundle = await loadBundle(id);
  if (!bundle || bundle.challenge.userId !== userId) throw new HttpError(404, "Goal not found.");
  return bundle;
}

export async function loadUserBundles(userId: string, statuses?: ChallengeStatus[]): Promise<Bundle[]> {
  const rows = statuses
    ? await sql("select * from challenges where user_id = $1 and status = any($2::text[]) order by created_at desc", [
        userId,
        statuses,
      ])
    : await sql("select * from challenges where user_id = $1 order by created_at desc limit 50", [userId]);
  return loadBundles(rows);
}

/** Loads the user's live bets, applying any deadlines that passed since the last look. */
export async function loadLiveBundles(userId: string, realNow = new Date()): Promise<Bundle[]> {
  const bundles = await loadUserBundles(userId, ["active", "pending_payment"]);
  let changed = false;
  for (const bundle of bundles) {
    if ((await syncBundle(bundle, realNow)).changed) changed = true;
  }
  return changed ? loadUserBundles(userId, ["active", "pending_payment"]) : bundles;
}

export interface CreateChallengeInput {
  title: string;
  why: string;
  category: string;
  tasks: { title: string; dueMinutes: number; daysMask: number; remindMinutes: number }[];
  coachCheckIn: boolean;
  coachDueMinutes: number;
  days: number;
  startOption: "today" | "tomorrow";
  stakeCents: number;
  latePenaltyPct: number;
  lifelines: number;
  rigid?: boolean;
  forfeitPlan?: ForfeitPlan;
  forfeitSteps?: number;
  forfeitPct?: number;
  charityId: string;
  timezone: string;
  source: "phone" | "watch";
}

export function paymentModeFor(user: User): "demo" | "stripe" {
  return user.provider === "demo" || !stripeEnabled() ? "demo" : "stripe";
}

export async function createChallenge(user: User, input: CreateChallengeInput): Promise<Bundle> {
  const [{ count }] = await sql<{ count: number }>(
    "select count(*)::int as count from challenges where user_id = $1 and status in ('active', 'pending_payment')",
    [user.id],
  );
  if (count >= MAX_ACTIVE_BETS) {
    throw new HttpError(409, `You already have ${MAX_ACTIVE_BETS} goals running. Finish or discard one first.`);
  }
  const id = newId("ch");
  const now = DateTime.now().setZone(input.timezone);
  const startDate = (input.startOption === "today" ? now : now.plus({ days: 1 })).toISODate()!;
  await transaction(async (q) => {
    await q(
      `insert into challenges (id, user_id, title, why, category, status, timezone, start_option, start_date, days,
         stake_cents, late_penalty_pct, lifelines, charity_id, payment_mode, source, calendar_token,
         rigid, forfeit_plan, forfeit_steps, forfeit_pct)
       values ($1, $2, $3, $4, $5, 'pending_payment', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
      [
        id,
        user.id,
        input.title,
        input.why,
        input.category,
        input.timezone,
        input.startOption,
        startDate,
        input.days,
        input.stakeCents,
        input.latePenaltyPct,
        input.lifelines,
        charityById(input.charityId).id,
        paymentModeFor(user),
        input.source,
        newToken("cal"),
        input.rigid ?? false,
        input.forfeitPlan ?? "all",
        input.forfeitSteps ?? DEFAULT_FORFEIT_STEPS,
        input.forfeitPct ?? DEFAULT_FORFEIT_PCT,
      ],
    );
    const tasks = input.tasks.map((t, i) => ({ ...t, kind: "task", position: i }));
    if (input.coachCheckIn) {
      tasks.push({
        title: COACH_TASK_TITLE,
        dueMinutes: input.coachDueMinutes,
        daysMask: ALL_DAYS_MASK,
        remindMinutes: 30,
        kind: "coach",
        position: tasks.length,
      });
    }
    for (const t of tasks) {
      await q(
        `insert into tasks (id, challenge_id, kind, title, due_minutes, days_mask, remind_minutes, position)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [newId("tk"), id, t.kind, t.title, t.dueMinutes, t.daysMask, t.remindMinutes, t.position],
      );
    }
  });
  return (await loadBundle(id))!;
}

export async function createFromTemplate(
  user: User,
  input: { templateId: string; days: number; stakeCents: number; charityId: string; startTomorrow: boolean },
): Promise<Bundle> {
  const template = templateById(input.templateId);
  if (!template) throw new HttpError(400, "Unknown goal template.");
  return createChallenge(user, {
    title: template.title,
    why: template.why,
    category: template.category,
    tasks: template.tasks.map((t) => ({ ...t, daysMask: ALL_DAYS_MASK, remindMinutes: 30 })),
    coachCheckIn: true,
    coachDueMinutes: DEFAULT_COACH_DUE_MINUTES,
    days: input.days,
    startOption: input.startTomorrow ? "tomorrow" : "today",
    stakeCents: input.stakeCents,
    latePenaltyPct: 5,
    lifelines: 1,
    charityId: input.charityId,
    timezone: user.timezone,
    source: "watch",
  });
}

export async function activateChallenge(
  challengeId: string,
  payment: { status: "demo" | "paid"; intentId?: string | null },
): Promise<boolean> {
  const bundle = await loadBundle(challengeId);
  if (!bundle || bundle.challenge.status !== "pending_payment") return false;
  const c = bundle.challenge;
  const now = DateTime.now().setZone(c.timezone);
  const startDate = (c.startOption === "today" ? now : now.plus({ days: 1 })).toISODate()!;
  const notes: NewNotification[] = [];
  const activated = await transaction(async (q) => {
    const rows = await q(
      `update challenges
          set status = 'active', activated_at = now(), start_date = $2, payment_status = $3,
              stripe_payment_intent_id = coalesce($4, stripe_payment_intent_id), clock_offset_minutes = 0
        where id = $1 and status = 'pending_payment'
        returning id`,
      [c.id, startDate, payment.status, payment.intentId ?? null],
    );
    if (rows.length === 0) return false;
    await q(
      `insert into ledger (id, challenge_id, user_id, kind, amount_cents, note, stripe_ref)
       values ($1, $2, $3, 'stake', $4, $5, $6)`,
      [
        newId("led"),
        c.id,
        c.userId,
        c.stakeCents,
        payment.status === "demo" ? "Demo deposit (no card charged)" : "Deposit paid",
        payment.intentId ?? null,
      ],
    );
    const first = buildTimeline({ ...c, status: "active", startDate, activatedAt: new Date().toISOString() }, bundle.tasks, [])
      .nextDeadline;
    const firstLabel = first
      ? DateTime.fromISO(first.dueAt).setZone(c.timezone).toFormat("ccc h:mm a")
      : "tomorrow";
    notes.push(
      await insertNotification(q, {
        userId: c.userId,
        challengeId: c.id,
        kind: "activated",
        title: `Goal started: ${c.title}`,
        body: `${formatMoney(c.stakeCents)} deposited for ${plural(c.days, "day")}. First deadline: ${firstLabel}.`,
      }),
    );
    return true;
  });
  deliverLater(notes);
  return activated;
}

async function endChallenge(
  q: Query,
  c: Challenge,
  status: "failed" | "quit",
  reason: string,
): Promise<NewNotification | null> {
  const rows = await q<{ stake_cents: number; forfeited_cents: number }>(
    `update challenges
        set status = $2, ended_at = now(), end_reason = $3,
            payment_status = case when payment_mode = 'stripe' then 'forfeited' else payment_status end
      where id = $1 and status = 'active'
      returning stake_cents, forfeited_cents`,
    [c.id, status, reason],
  );
  if (rows.length === 0) return null;
  const remaining = Math.max(Number(rows[0].stake_cents) - Number(rows[0].forfeited_cents), 0);
  const charity = charityById(c.charityId);
  const split = splitForfeit(remaining);
  if (remaining > 0) {
    await q("update challenges set forfeited_cents = stake_cents where id = $1", [c.id]);
    await q(
      `insert into ledger (id, challenge_id, user_id, kind, amount_cents, charity_cents, platform_cents, charity_id, note)
       values ($1, $2, $3, 'forfeit', $4, $5, $6, $7, $8)`,
      [
        newId("led"),
        c.id,
        c.userId,
        remaining,
        split.charityCents,
        split.platformCents,
        charity.id,
        status === "quit" ? "Quit: remaining deposit forfeited" : "Goal missed: remaining deposit forfeited",
      ],
    );
  }
  const donation = `${formatMoney(split.charityCents)} goes to ${charity.name} and ${formatMoney(split.platformCents)} to FollowThru.`;
  if (status === "quit") {
    return insertNotification(q, {
      userId: c.userId,
      challengeId: c.id,
      kind: "quit",
      title: `You quit: ${c.title}`,
      body: remaining > 0 ? `${formatMoney(remaining)} forfeited. ${donation}` : "Nothing was left of your deposit.",
    });
  }
  return insertNotification(q, {
    userId: c.userId,
    challengeId: c.id,
    kind: "failed",
    title: `Goal missed: ${c.title}`,
    body:
      reason === "drained"
        ? "Late and missed days used up your whole deposit. Ready to try again?"
        : ["Too many missed days.", remaining > 0 ? donation : null, "Ready to try again?"].filter(Boolean).join(" "),
  });
}

/** Says what a missed day did and what the next one will do, so losing money is never a surprise. */
function strikeMessage(c: Challenge, strikes: number, takenCents: number, leftCents: number): string {
  const free = c.lifelines - strikes;
  const next = Math.min(missedDayCents(c, strikes + 1), leftCents);
  const step = strikes - c.lifelines;
  const took =
    takenCents > 0
      ? `${formatMoney(takenCents)} taken${c.forfeitPlan === "steps" ? ` (step ${step} of ${c.forfeitSteps})` : ""} and it doesn't come back. ${formatMoney(leftCents)} is still yours.`
      : free > 0
        ? `${plural(free, "lifeline")} left.`
        : "No lifelines left.";
  const warning = next >= leftCents ? "Miss one more day and the rest of your deposit is gone." : `Your next missed day takes ${formatMoney(next)}.`;
  return free > 0 ? `Strike ${strikes}. ${took}` : `Strike ${strikes}. ${took} ${warning}`;
}

/** Persists everything the engine says should have happened by now. Safe to run concurrently. */
export async function syncBundle(bundle: Bundle, realNow = new Date()): Promise<{ changed: boolean }> {
  const c = bundle.challenge;
  const actions = evaluateChallenge(c, bundle.tasks, bundle.taskDays, realNow);
  if (actions.length === 0) return { changed: false };
  const taskTitle = (id: string) => bundle.tasks.find((t) => t.id === id)?.title ?? "Task";
  const charity = charityById(c.charityId);
  const notes: NewNotification[] = [];
  let refundDue = false;
  let left = c.stakeCents - c.forfeitedCents;
  const missedOn = new Map<string, string[]>();
  const lost = actions.some((a) => a.type === "fail");
  const takes = new Map(actions.flatMap((a) => (a.type === "take" ? [[a.localDate, a.amountCents] as const] : [])));

  await transaction(async (q) => {
    for (const action of actions) {
      if (action.type === "excuse") {
        await q(
          `insert into task_days (id, challenge_id, task_id, local_date, status) values ($1, $2, $3, $4, 'excused')
           on conflict (task_id, local_date) do nothing`,
          [newId("td"), c.id, action.taskId, action.localDate],
        );
      } else if (action.type === "overdue") {
        const inserted = await q(
          `insert into task_days (id, challenge_id, task_id, local_date, status, penalty_cents)
           values ($1, $2, $3, $4, 'overdue', $5)
           on conflict (task_id, local_date) do nothing returning id`,
          [newId("td"), c.id, action.taskId, action.localDate, action.penaltyCents],
        );
        if (inserted.length === 0) continue;
        const title = taskTitle(action.taskId);
        left -= action.penaltyCents;
        if (action.penaltyCents > 0) {
          const split = splitForfeit(action.penaltyCents);
          await q("update challenges set forfeited_cents = forfeited_cents + $2 where id = $1", [
            c.id,
            action.penaltyCents,
          ]);
          await q(
            `insert into ledger (id, challenge_id, user_id, kind, amount_cents, charity_cents, platform_cents, charity_id, note)
             values ($1, $2, $3, 'penalty', $4, $5, $6, $7, $8)`,
            [
              newId("led"),
              c.id,
              c.userId,
              action.penaltyCents,
              split.charityCents,
              split.platformCents,
              charity.id,
              `Late: ${title} (${DateTime.fromISO(action.localDate).toFormat("LLL d")})`,
            ],
          );
          notes.push(
            await insertNotification(q, {
              userId: c.userId,
              challengeId: c.id,
              kind: "penalty",
              title: `Late: ${title}`,
              body: `${formatMoney(action.penaltyCents)} forfeited, ${formatMoney(split.charityCents)} of it to ${charity.name}. Check in before midnight to avoid a strike.`,
            }),
          );
        } else {
          notes.push(
            await insertNotification(q, {
              userId: c.userId,
              challengeId: c.id,
              kind: "overdue",
              title: `Deadline passed: ${title}`,
              body: "Check in before midnight or it counts as a missed day.",
            }),
          );
        }
      } else if (action.type === "missed") {
        const updated = await q(
          `update task_days set status = 'missed' where task_id = $1 and local_date = $2 and status = 'overdue' returning id`,
          [action.taskId, action.localDate],
        );
        if (updated.length === 0) continue;
        const titles = missedOn.get(action.localDate) ?? [];
        missedOn.set(action.localDate, [...titles, taskTitle(action.taskId)]);
        // One note per missed day. When the day also takes money, or ends the goal, that note says it all.
        if (titles.length > 0 || lost || takes.has(action.localDate)) continue;
        notes.push(
          await insertNotification(q, {
            userId: c.userId,
            challengeId: c.id,
            kind: "strike",
            title: `Missed: ${taskTitle(action.taskId)}`,
            body: strikeMessage(c, action.strikes, 0, left),
          }),
        );
      } else if (action.type === "take") {
        const taken = await q(
          "insert into missed_day_takes (challenge_id, local_date, amount_cents) values ($1, $2, $3) on conflict do nothing returning local_date",
          [c.id, action.localDate, action.amountCents],
        );
        left -= action.amountCents;
        if (taken.length === 0) continue;
        const split = splitForfeit(action.amountCents);
        const date = DateTime.fromISO(action.localDate).toFormat("LLL d");
        await q("update challenges set forfeited_cents = forfeited_cents + $2 where id = $1", [c.id, action.amountCents]);
        await q(
          `insert into ledger (id, challenge_id, user_id, kind, amount_cents, charity_cents, platform_cents, charity_id, note)
           values ($1, $2, $3, 'forfeit', $4, $5, $6, $7, $8)`,
          [
            newId("led"),
            c.id,
            c.userId,
            action.amountCents,
            split.charityCents,
            split.platformCents,
            charity.id,
            c.forfeitPlan === "steps" ? `Missed ${date}: step ${action.strikes - c.lifelines} of ${c.forfeitSteps}` : `Missed ${date}`,
          ],
        );
        // With nothing left the goal ends right here, and that note says it.
        if (left <= 0) continue;
        notes.push(
          await insertNotification(q, {
            userId: c.userId,
            challengeId: c.id,
            kind: "taken",
            title: `You missed ${date}: ${c.title}`,
            body: `${strikeMessage(c, action.strikes, action.amountCents, left)} ${formatMoney(split.charityCents)} of it goes to ${charity.name}.`,
          }),
        );
      } else if (action.type === "fail") {
        const note = await endChallenge(q, c, "failed", action.reason);
        if (note) notes.push(note);
      } else if (action.type === "complete") {
        const rows = await q<{ stake_cents: number; forfeited_cents: number }>(
          `update challenges
              set status = 'completed', ended_at = now(), end_reason = 'completed',
                  refunded_cents = greatest(stake_cents - forfeited_cents, 0),
                  payment_status = case when payment_mode = 'stripe' and stake_cents > forfeited_cents
                                        then 'refund_pending' else payment_status end
            where id = $1 and status = 'active'
            returning stake_cents, forfeited_cents`,
          [c.id],
        );
        if (rows.length === 0) continue;
        const remaining = Math.max(Number(rows[0].stake_cents) - Number(rows[0].forfeited_cents), 0);
        if (remaining > 0) {
          await q(
            `insert into ledger (id, challenge_id, user_id, kind, amount_cents, note)
             values ($1, $2, $3, 'refund', $4, $5)`,
            [newId("led"), c.id, c.userId, remaining, c.paymentMode === "demo" ? "Demo refund" : "Deposit refunded"],
          );
          refundDue = c.paymentMode === "stripe";
        }
        notes.push(
          await insertNotification(q, {
            userId: c.userId,
            challengeId: c.id,
            kind: "completed",
            title: "You followed through!",
            body:
              remaining > 0
                ? `${formatMoney(remaining)} is on its way back to you${c.paymentMode === "demo" ? " (demo: no real money moved)" : ""}.`
                : "Penalties took your deposit, but you finished. Respect.",
          }),
        );
      }
    }
  });

  if (refundDue) await processRefund(c.id);
  deliverLater(notes);
  return { changed: true };
}

export async function processRefund(challengeId: string): Promise<void> {
  const bundle = await loadBundle(challengeId);
  if (!bundle) return;
  const c = bundle.challenge;
  if (c.paymentMode !== "stripe" || c.paymentStatus !== "refund_pending" || !c.stripePaymentIntentId) return;
  // The bank decides first. If it gave the money back itself, there is nothing left to refund.
  if (c.disputeStatus === "open") return;
  if (c.disputeStatus === "lost") {
    await sql("update challenges set payment_status = 'disputed' where id = $1", [c.id]);
    return;
  }
  if (c.paymentLive !== stripeLive()) {
    // Test money left over from before the live keys. Never the other way round: that one keeps waiting.
    if (c.paymentLive === false) await sql("update challenges set payment_status = 'refunded' where id = $1", [c.id]);
    else console.error(`[refund] ${c.id} was paid for real, but the server has Stripe's test keys`);
    return;
  }
  try {
    const refundId = await refundStake(
      { id: c.id, userId: c.userId, stripePaymentIntentId: c.stripePaymentIntentId },
      c.refundedCents,
    );
    await sql(
      `update challenges set payment_status = case when refunded_cents >= stake_cents then 'refunded' else 'partially_refunded' end
        where id = $1 and payment_status = 'refund_pending'`,
      [c.id],
    );
    await sql("update ledger set stripe_ref = $2 where challenge_id = $1 and kind = 'refund' and stripe_ref is null", [
      c.id,
      refundId,
    ]);
  } catch (error) {
    console.error(`[refund] ${c.id} failed, will retry: ${error instanceof Error ? error.message : "unknown"}`);
  }
}

export async function checkInTask(
  userId: string,
  challengeId: string,
  taskId: string,
  opts: { note?: string; allowCoach?: boolean; realNow?: Date } = {},
): Promise<{ status: "done" | "late"; message: string }> {
  const realNow = opts.realNow ?? new Date();
  await syncBundle(await loadOwnedBundle(userId, challengeId), realNow);
  const bundle = await loadOwnedBundle(userId, challengeId);
  const task = bundle.tasks.find((t) => t.id === taskId);
  if (!task) throw new HttpError(404, "Task not found.");
  if (task.kind === "coach" && !opts.allowCoach) {
    throw new HttpError(400, "Do this one by checking in with your coach.");
  }
  return applyCheckIn(bundle, task, opts.note ?? null, realNow);
}

async function applyCheckIn(
  bundle: Bundle,
  task: EngineTask,
  note: string | null,
  realNow: Date,
): Promise<{ status: "done" | "late"; message: string }> {
  const c = bundle.challenge;
  const plan = planCheckIn(c, task, bundle.taskDays, realNow);
  if (!plan.ok) throw new HttpError(plan.code, plan.error);
  const checkedInAt = effectiveNow(c, realNow).toUTC().toISO();
  const rows =
    plan.op === "insert"
      ? await sql(
          `insert into task_days (id, challenge_id, task_id, local_date, status, checked_in_at, note)
           values ($1, $2, $3, $4, 'done', $5, $6)
           on conflict (task_id, local_date) do nothing returning id`,
          [newId("td"), c.id, task.id, plan.localDate, checkedInAt, note],
        )
      : await sql(
          `update task_days set status = 'late', checked_in_at = $3, note = $4
            where task_id = $1 and local_date = $2 and status = 'overdue' returning id`,
          [task.id, plan.localDate, checkedInAt, note],
        );
  if (rows.length === 0) throw new HttpError(409, "Already checked in today.");
  const atStake = formatMoney(c.stakeCents - c.forfeitedCents);
  return plan.status === "done"
    ? { status: "done", message: `On time. ${atStake} still yours.` }
    : { status: "late", message: "Late, but you showed up. No strike today." };
}

/** Marks today's coach check-in done on every live bet that has one pending. */
export async function coachCheckIn(userId: string, realNow = new Date()): Promise<number> {
  const bundles = await loadLiveBundles(userId, realNow);
  let recorded = 0;
  for (const bundle of bundles) {
    if (bundle.challenge.status !== "active") continue;
    const task = bundle.tasks.find((t) => t.kind === "coach");
    if (!task) continue;
    const plan = planCheckIn(bundle.challenge, task, bundle.taskDays, realNow);
    if (!plan.ok) continue;
    try {
      await applyCheckIn(bundle, task, "Coach check-in", realNow);
      recorded += 1;
    } catch {
      // already recorded by a concurrent request
    }
  }
  return recorded;
}

export async function quitChallenge(userId: string, challengeId: string): Promise<"quit" | "cancelled"> {
  const bundle = await loadOwnedBundle(userId, challengeId);
  if (bundle.challenge.status === "pending_payment") {
    await sql("update challenges set status = 'cancelled', ended_at = now(), end_reason = 'cancelled' where id = $1 and status = 'pending_payment'", [
      challengeId,
    ]);
    return "cancelled";
  }
  if (bundle.challenge.status !== "active") throw new HttpError(409, "This goal has already ended.");
  if (bundle.challenge.rigid) {
    throw new HttpError(403, "This is a rigid goal. You chose no way out when you set it up, so it runs to the end.");
  }
  await syncBundle(bundle, new Date());
  const fresh = await loadOwnedBundle(userId, challengeId);
  if (fresh.challenge.status !== "active") throw new HttpError(409, "This goal has already ended.");
  const note = await transaction((q) => endChallenge(q, fresh.challenge, "quit", "quit"));
  if (note) deliverLater([note]);
  return "quit";
}

export async function timeTravel(
  userId: string,
  challengeId: string,
  to: "next_deadline" | "next_day" | "end",
): Promise<void> {
  const bundle = await loadOwnedBundle(userId, challengeId);
  const c = bundle.challenge;
  if (c.paymentMode !== "demo") throw new HttpError(403, "Time travel only works on demo goals.");
  if (c.status !== "active") throw new HttpError(409, "This goal isn't active.");
  const offset = timeTravelOffset(c, bundle.tasks, bundle.taskDays, to);
  await sql("update challenges set clock_offset_minutes = $2 where id = $1", [c.id, offset]);
  const moved = await loadOwnedBundle(userId, challengeId);
  await syncBundle(moved);
}

export function buildView(bundle: Bundle, realNow = new Date()): ChallengeView {
  const { challenge: c, tasks, taskDays } = bundle;
  const timeline = buildTimeline(c, tasks, taskDays, realNow);
  const label = (dueAt: string) => DateTime.fromISO(dueAt).setZone(c.timezone).toFormat("h:mm a");
  const live = c.status === "active";
  const atStakeCents =
    c.status === "completed"
      ? c.refundedCents
      : c.status === "failed" || c.status === "quit"
        ? 0
        : Math.max(c.stakeCents - c.forfeitedCents, 0);
  return {
    id: c.id,
    title: c.title,
    why: c.why,
    category: c.category,
    status: c.status,
    demo: c.paymentMode === "demo",
    paymentMode: c.paymentMode,
    paymentStatus: c.paymentStatus,
    source: c.source,
    timezone: c.timezone,
    startOption: c.startOption,
    startDate: c.startDate,
    endDate: dateForDay(c, c.days - 1),
    days: c.days,
    dayIndex: timeline.dayIndex,
    dayNumber: Math.min(Math.max(timeline.dayIndex + 1, 0), c.days),
    currency: c.currency,
    stakeCents: c.stakeCents,
    atStakeCents,
    forfeitedCents: c.forfeitedCents,
    refundedCents: c.refundedCents,
    latePenaltyPct: c.latePenaltyPct,
    latePenaltyCents: latePenaltyCents(c),
    lifelines: c.lifelines,
    lifelinesLeft: Math.max(c.lifelines - timeline.strikes, 0),
    strikes: timeline.strikes,
    rigid: c.rigid,
    forfeitPlan: c.forfeitPlan,
    forfeitSteps: c.forfeitSteps,
    forfeitPct: c.forfeitPct,
    nextMissCents: live ? Math.min(missedDayCents(c, timeline.strikes + 1), atStakeCents) : 0,
    streak: computeStreak(c, tasks, taskDays, realNow),
    charity: charityById(c.charityId),
    tasks: tasks.map((t) => ({
      id: t.id,
      kind: t.kind,
      title: t.title,
      dueMinutes: t.dueMinutes,
      dueLabel: formatMinutes(t.dueMinutes),
      daysMask: t.daysMask,
      remindMinutes: t.remindMinutes,
    })),
    today:
      live && timeline.today
        ? {
            date: timeline.today.date,
            tasks: timeline.today.tasks.map((t) => ({
              id: t.taskId,
              kind: t.kind,
              title: t.title,
              dueAt: t.dueAt,
              dueLabel: label(t.dueAt),
              status: t.status,
              penaltyCents: t.penaltyCents,
              checkedInAt: t.checkedInAt,
              canCheckIn: t.status === "upcoming" || t.status === "overdue",
            })),
          }
        : null,
    nextDeadline: live ? timeline.nextDeadline : null,
    calendar: timeline.days.map((d) => ({
      index: d.index,
      date: d.date,
      state: d.state,
      tasks: d.tasks.map((t) => ({
        taskId: t.taskId,
        kind: t.kind,
        title: t.title,
        status: t.status,
        dueAt: t.dueAt,
        dueLabel: label(t.dueAt),
        penaltyCents: t.penaltyCents,
      })),
    })),
    stats: timeline.stats,
    createdAt: c.createdAt,
    activatedAt: c.activatedAt,
    endedAt: c.endedAt,
    endReason: c.endReason,
    startsAt: DateTime.fromISO(c.startDate, { zone: c.timezone }).startOf("day").toUTC().toISO()!,
    endsAt: challengeEndsAt(c).toUTC().toISO()!,
    clockOffsetMinutes: c.clockOffsetMinutes,
    effectiveNow: timeline.now.toUTC().toISO()!,
    calendarPath: c.calendarToken ? `/api/calendar/${c.calendarToken}` : null,
  };
}

export async function loadBundleByCalendarToken(token: string): Promise<Bundle | null> {
  const rows = await sql("select * from challenges where calendar_token = $1 and status in ('active', 'pending_payment')", [
    token,
  ]);
  return (await loadBundles(rows))[0] ?? null;
}

export async function ledgerFor(challengeId: string): Promise<LedgerEntryView[]> {
  const rows = await sql("select * from ledger where challenge_id = $1 order by created_at, id", [challengeId]);
  return rows.map((r) => ({
    id: String(r.id),
    kind: r.kind as LedgerEntryView["kind"],
    amountCents: Number(r.amount_cents),
    charityCents: Number(r.charity_cents),
    platformCents: Number(r.platform_cents),
    note: String(r.note),
    createdAt: iso(r.created_at)!,
  }));
}

export async function userStats(userId: string): Promise<UserStats> {
  const [counts] = await sql<Record<string, number>>(
    `select count(*) filter (where status = 'active')::int as active,
            count(*) filter (where status = 'completed')::int as completed,
            count(*) filter (where status = 'failed')::int as failed,
            count(*) filter (where status = 'quit')::int as quit
       from challenges where user_id = $1`,
    [userId],
  );
  const [money] = await sql<Record<string, number>>(
    `select coalesce(sum(charity_cents) filter (where kind in ('penalty', 'forfeit')), 0)::int as donated,
            coalesce(sum(amount_cents) filter (where kind = 'refund'), 0)::int as refunded,
            coalesce(sum(amount_cents) filter (where kind in ('penalty', 'forfeit')), 0)::int as forfeited
       from ledger where user_id = $1`,
    [userId],
  );
  return {
    activeBets: counts.active,
    completed: counts.completed,
    failed: counts.failed,
    quit: counts.quit,
    donatedCents: money.donated,
    refundedCents: money.refunded,
    forfeitedCents: money.forfeited,
  };
}
