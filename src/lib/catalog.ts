export const APP_NAME = "FollowThru";
/** Shown on the privacy page. Both app stores want a monitored address here before release. */
export const SUPPORT_EMAIL: string | null = "info@advizion.ai";
/** An hour of fast talking fits. For journal entries, notes, and what is said to the planner or the coach. */
export const LONG_TEXT = 100_000;
export const PLATFORM_FEE_PERCENT = 30;
export const MIN_STAKE_CENTS = 500;
export const MAX_STAKE_CENTS = 100_000;
export const MAX_ACTIVE_BETS = 3;
export const MAX_TASKS = 5;
export const COACH_TASK_TITLE = "Check in with your coach";

export interface Charity {
  id: string;
  name: string;
  cause: string;
  blurb: string;
  url: string;
}

export const CHARITIES: Charity[] = [
  {
    id: "american-cancer-society",
    name: "American Cancer Society",
    cause: "Cancer research",
    blurb: "Funds cancer research and supports patients and families across the US.",
    url: "https://www.cancer.org",
  },
  {
    id: "st-jude",
    name: "St. Jude Children's Research Hospital",
    cause: "Childhood cancer research",
    blurb: "Researches and treats childhood cancer. Families never receive a bill.",
    url: "https://www.stjude.org",
  },
  {
    id: "cancer-research-uk",
    name: "Cancer Research UK",
    cause: "Cancer research",
    blurb: "The world's largest independent cancer research charity.",
    url: "https://www.cancerresearchuk.org",
  },
  {
    id: "doctors-without-borders",
    name: "Doctors Without Borders",
    cause: "Emergency medical care",
    blurb: "Medical teams in conflict zones, epidemics and disasters.",
    url: "https://www.doctorswithoutborders.org",
  },
  {
    id: "feeding-america",
    name: "Feeding America",
    cause: "Hunger relief",
    blurb: "A nationwide network of food banks fighting hunger.",
    url: "https://www.feedingamerica.org",
  },
  {
    id: "charity-water",
    name: "charity: water",
    cause: "Clean water",
    blurb: "Brings clean and safe drinking water to people in need.",
    url: "https://www.charitywater.org",
  },
  {
    id: "nami",
    name: "NAMI",
    cause: "Mental health",
    blurb: "Education, support and advocacy for people affected by mental illness.",
    url: "https://www.nami.org",
  },
  {
    id: "wwf",
    name: "World Wildlife Fund",
    cause: "Wildlife and climate",
    blurb: "Protects wildlife and the places they live.",
    url: "https://www.worldwildlife.org",
  },
];

export const DEFAULT_CHARITY_ID = CHARITIES[0].id;

export function charityById(id: string): Charity {
  return CHARITIES.find((c) => c.id === id) ?? CHARITIES[0];
}

export const CATEGORIES = [
  { id: "fitness", label: "Fitness" },
  { id: "health", label: "Health" },
  { id: "habits", label: "Habits" },
  { id: "learning", label: "Learning" },
  { id: "mind", label: "Mind" },
  { id: "career", label: "Career" },
  { id: "other", label: "Other" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

export interface TemplateTask {
  title: string;
  dueMinutes: number;
}

export interface BetTemplate {
  id: string;
  title: string;
  category: CategoryId;
  why: string;
  tasks: TemplateTask[];
}

export const TEMPLATES: BetTemplate[] = [
  {
    id: "workout",
    title: "Work out every day",
    category: "fitness",
    why: "I want to feel strong and have energy again.",
    tasks: [{ title: "Work out 30 min", dueMinutes: 20 * 60 }],
  },
  {
    id: "early-riser",
    title: "Wake up at 6 AM",
    category: "habits",
    why: "Mornings are the only time that's fully mine.",
    tasks: [{ title: "Out of bed and checked in", dueMinutes: 6 * 60 + 15 }],
  },
  {
    id: "steps",
    title: "Walk 10,000 steps",
    category: "fitness",
    why: "I sit all day and it's catching up with me.",
    tasks: [{ title: "Hit 10,000 steps", dueMinutes: 21 * 60 + 30 }],
  },
  {
    id: "no-alcohol",
    title: "No alcohol",
    category: "health",
    why: "Better sleep, clearer head, more money.",
    tasks: [{ title: "Alcohol-free today", dueMinutes: 22 * 60 }],
  },
  {
    id: "no-sugar",
    title: "Quit added sugar",
    category: "health",
    why: "I want to stop the energy crashes.",
    tasks: [{ title: "No added sugar today", dueMinutes: 21 * 60 + 30 }],
  },
  {
    id: "read",
    title: "Read every day",
    category: "learning",
    why: "Less scrolling, more learning.",
    tasks: [{ title: "Read 20 pages", dueMinutes: 22 * 60 }],
  },
  {
    id: "study",
    title: "Study 1 hour a day",
    category: "learning",
    why: "I'm done postponing this exam.",
    tasks: [{ title: "Study 60 min", dueMinutes: 21 * 60 }],
  },
  {
    id: "meditate",
    title: "Meditate daily",
    category: "mind",
    why: "I want to stop reacting and start responding.",
    tasks: [{ title: "Meditate 10 min", dueMinutes: 9 * 60 }],
  },
  {
    id: "quit-smoking",
    title: "Quit smoking",
    category: "health",
    why: "For my lungs and the people who love me.",
    tasks: [{ title: "Smoke-free today", dueMinutes: 22 * 60 }],
  },
  {
    id: "deep-work",
    title: "Build my business",
    category: "career",
    why: "Nobody is coming to build it for me.",
    tasks: [{ title: "2 hours of deep work", dueMinutes: 18 * 60 }],
  },
];

export function templateById(id: string): BetTemplate | undefined {
  return TEMPLATES.find((t) => t.id === id);
}

export const DURATION_OPTIONS = [7, 14, 21, 30, 60, 90];
export const STAKE_OPTIONS_CENTS = [2500, 5000, 10000, 25000, 50000];
export const LATE_PENALTY_OPTIONS = [0, 2, 5, 10];
export const LIFELINE_OPTIONS = [0, 1, 2, 3];
export const FORFEIT_STEP_OPTIONS = [2, 3, 4, 5];
export const DEFAULT_FORFEIT_STEPS = 3;
export const FORFEIT_PCT_OPTIONS = [5, 10, 20, 25];
export const DEFAULT_FORFEIT_PCT = 10;
export const REMINDER_OPTIONS = [0, 10, 30, 60];
export const TODO_REMINDER_OPTIONS = [0, 5, 10, 30, 60];

export const WATCH_DURATIONS = [7, 14, 21, 30];
export const WATCH_STAKES_CENTS = [2500, 5000, 10000, 25000];

export const DEFAULT_COACH_DUE_MINUTES = 21 * 60;
