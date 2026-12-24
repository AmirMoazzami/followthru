import "server-only";
import { z } from "zod";
import {
  CATEGORIES,
  CHARITIES,
  DEFAULT_COACH_DUE_MINUTES,
  DEFAULT_FORFEIT_PCT,
  DEFAULT_FORFEIT_STEPS,
  FORFEIT_PCT_OPTIONS,
  FORFEIT_STEP_OPTIONS,
  LATE_PENALTY_OPTIONS,
  LIFELINE_OPTIONS,
  MAX_STAKE_CENTS,
  MAX_TASKS,
  MIN_STAKE_CENTS,
  REMINDER_OPTIONS,
  TEMPLATES,
  WATCH_DURATIONS,
  WATCH_STAKES_CENTS,
} from "@/lib/catalog";
import { EXTRA_LIFELINES } from "@/lib/reputation";

const charityId = z.string().refine((id) => CHARITIES.some((c) => c.id === id), "Unknown charity");
const minutesOfDay = z.number().int().min(0).max(1439);

export const createChallengeSchema = z.object({
  title: z.string().trim().min(3, "Give your goal a few more words").max(80),
  why: z.string().trim().max(300).default(""),
  category: z.enum(CATEGORIES.map((c) => c.id) as [string, ...string[]]),
  tasks: z
    .array(
      z.object({
        title: z.string().trim().min(2, "Each task needs a name").max(60),
        dueMinutes: minutesOfDay,
        daysMask: z.number().int().min(1, "Pick at least one day").max(127).default(127),
        remindMinutes: z
          .number()
          .int()
          .refine((v) => REMINDER_OPTIONS.includes(v), "Unsupported reminder")
          .default(30),
      }),
    )
    .min(1, "Add at least one daily task")
    .max(MAX_TASKS),
  coachCheckIn: z.boolean().default(true),
  coachDueMinutes: minutesOfDay.default(DEFAULT_COACH_DUE_MINUTES),
  days: z.number().int().min(3).max(180),
  startOption: z.enum(["today", "tomorrow"]),
  stakeCents: z.number().int().min(MIN_STAKE_CENTS).max(MAX_STAKE_CENTS),
  latePenaltyPct: z
    .number()
    .int()
    .refine((v) => LATE_PENALTY_OPTIONS.includes(v), "Unsupported late penalty"),
  lifelines: z
    .number()
    .int()
    .refine((v) => LIFELINE_OPTIONS.includes(v) || v === EXTRA_LIFELINES, "Unsupported lifelines"),
  rigid: z.boolean().default(false),
  forfeitPlan: z.enum(["all", "steps", "daily"]).default("all"),
  forfeitSteps: z
    .number()
    .int()
    .refine((v) => FORFEIT_STEP_OPTIONS.includes(v), "Unsupported number of steps")
    .default(DEFAULT_FORFEIT_STEPS),
  forfeitPct: z
    .number()
    .int()
    .refine((v) => FORFEIT_PCT_OPTIONS.includes(v), "Unsupported daily share")
    .default(DEFAULT_FORFEIT_PCT),
  charityId,
  timezone: z.string().max(64).optional(),
});

export const quickBetSchema = z.object({
  templateId: z.string().refine((id) => TEMPLATES.some((t) => t.id === id), "Unknown goal"),
  days: z
    .number()
    .int()
    .refine((v) => WATCH_DURATIONS.includes(v), "Unsupported duration"),
  stakeCents: z
    .number()
    .int()
    .refine((v) => WATCH_STAKES_CENTS.includes(v), "Unsupported deposit"),
  charityId,
  startTomorrow: z.boolean().default(true),
});

export const idParam = z.string().min(3).max(64).regex(/^[\w-]+$/);
