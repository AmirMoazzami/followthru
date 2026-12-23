import type { Charity } from "./catalog";
import type { ChallengeStatus, DayState, TaskKind, TaskStatus } from "./engine";

export type { ChallengeStatus, DayState, TaskKind, TaskStatus };

export interface UserView {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  provider: "email" | "google" | "demo";
  timezone: string;
  paymentsLive: boolean;
  hasSavedCard: boolean;
  isAdmin: boolean;
}

export interface UserStats {
  activeBets: number;
  completed: number;
  failed: number;
  quit: number;
  donatedCents: number;
  refundedCents: number;
  forfeitedCents: number;
}

export interface TaskView {
  id: string;
  kind: TaskKind;
  title: string;
  dueMinutes: number;
  dueLabel: string;
  daysMask: number;
  remindMinutes: number;
}

export interface TodayTaskView {
  id: string;
  kind: TaskKind;
  title: string;
  dueAt: string;
  dueLabel: string;
  status: TaskStatus;
  penaltyCents: number;
  checkedInAt: string | null;
  canCheckIn: boolean;
}

export interface CalendarDayView {
  index: number;
  date: string;
  state: DayState;
  tasks: {
    taskId: string;
    kind: TaskKind;
    title: string;
    status: TaskStatus;
    dueAt: string;
    dueLabel: string;
    penaltyCents: number;
  }[];
}

export interface ChallengeView {
  id: string;
  title: string;
  why: string;
  category: string;
  status: ChallengeStatus;
  demo: boolean;
  paymentMode: "demo" | "stripe";
  paymentStatus: string;
  source: string;
  timezone: string;
  startOption: "today" | "tomorrow";
  startDate: string;
  endDate: string;
  days: number;
  dayIndex: number;
  dayNumber: number;
  currency: string;
  stakeCents: number;
  atStakeCents: number;
  forfeitedCents: number;
  refundedCents: number;
  latePenaltyPct: number;
  latePenaltyCents: number;
  lifelines: number;
  lifelinesLeft: number;
  strikes: number;
  streak: number;
  charity: Charity;
  tasks: TaskView[];
  today: { date: string; tasks: TodayTaskView[] } | null;
  nextDeadline: { taskId: string; title: string; dueAt: string } | null;
  calendar: CalendarDayView[];
  stats: { perfectDays: number; lateCount: number; missedCount: number; doneCount: number; completionRate: number };
  createdAt: string;
  activatedAt: string | null;
  endedAt: string | null;
  endReason: string | null;
  startsAt: string;
  endsAt: string;
  clockOffsetMinutes: number;
  effectiveNow: string;
  calendarPath: string | null;
}

export interface LedgerEntryView {
  id: string;
  kind: "stake" | "penalty" | "forfeit" | "refund";
  amountCents: number;
  charityCents: number;
  platformCents: number;
  note: string;
  createdAt: string;
}

export interface NotificationView {
  id: string;
  kind: string;
  title: string;
  body: string;
  challengeId: string | null;
  read: boolean;
  createdAt: string;
}

export interface CoachMessageView {
  id: string;
  role: "user" | "assistant";
  content: string;
  kind: "chat" | "checkin" | "feedback" | "followup";
  createdAt: string;
}

export interface TodoView {
  id: string;
  title: string;
  priority: 1 | 2 | 3;
  durationMinutes: number;
  scheduledAt: string;
  fixed: boolean;
  remindMinutes: number;
  status: "open" | "done";
  postponedCount: number;
  doneAt: string | null;
}

export interface DaySettingsView {
  wakeMinutes: number;
  sleepMinutes: number;
  eveningMinutes: number;
  /** Rebuild the rest of the day when something is missed. */
  autoReplan: boolean;
  wakeAlarm: boolean;
  wakeMusicUrl: string;
  /** Which time boxes put an Android phone in Do Not Disturb. */
  quietPhone: "off" | "high" | "all";
}

export interface DayView {
  settings: DaySettingsView;
  startedAt: string | null;
}

export interface DayStartResult {
  startedAt: string;
  /** How many of today's to-dos were left over from earlier days. */
  carried: number;
  today: TodoView[];
}

export interface MemoryView {
  id: string;
  /** A note the user wrote, a fact worth keeping, or something the coach checks back on. */
  kind: "note" | "fact" | "struggle";
  body: string;
  followUpOn: string | null;
  createdAt: string;
}

export interface TalkResult {
  reply: string;
  changes: string[];
  undoId: string | null;
}

export interface CalendarConnectionView {
  available: boolean;
  status: "off" | "ok" | "reconnect";
  syncedAt: string | null;
}

export interface JournalEntryView {
  id: string;
  date: string;
  mood: number | null;
  body: string;
  createdAt: string;
}

/** "aws" is Claude running in our own AWS account. */
export type CoachProvider = "aws" | "openai" | "anthropic" | "builtin";

export interface PublicConfig {
  appName: string;
  googleWebClientId: string | null;
  googleIosClientId: string | null;
  stripePublishableKey: string | null;
  paymentsLive: boolean;
  emailLoginEnabled: boolean;
  demoLoginEnabled: boolean;
  coachProvider: CoachProvider;
  voiceEnabled: boolean;
  platformFeePercent: number;
}
