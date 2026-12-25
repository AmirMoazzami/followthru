import type { Charity } from "./catalog";
import type { ChallengeStatus, DayState, ForfeitPlan, TaskKind, TaskStatus } from "./engine";
import type { Score, ThemeId } from "./reputation";

export type { ChallengeStatus, DayState, ForfeitPlan, TaskKind, TaskStatus };

export interface UserView {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  provider: "email" | "google" | "demo";
  hasPassword: boolean;
  timezone: string;
  paymentsLive: boolean;
  hasSavedCard: boolean;
  isAdmin: boolean;
  ai: AiState;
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

/** A goal someone won against themselves. */
export interface WinView {
  id: string;
  title: string;
  /** What they wrote on day 1. */
  why: string;
  days: number;
  onTime: number;
  due: number;
  startedOn: string;
  /** Sample or test money: only its owner ever sees it. */
  practice: boolean;
  onProfile: boolean;
}

export interface ProfileView {
  /** The name for the public page. Empty until they choose one. */
  name: string;
  theme: ThemeId;
  public: boolean;
  /** Where the public page is, while it's on. */
  path: string | null;
  /** True while the score comes from sample or test money. */
  practice: boolean;
  score: Score;
  wins: WinView[];
}

/** Everything a stranger with the link gets. Nothing goes in here that its owner didn't choose to show. */
export interface PublicProfileView {
  name: string;
  theme: ThemeId;
  score: Score;
  wins: Pick<WinView, "id" | "title" | "why" | "days" | "onTime" | "due">[];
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
  /** No quitting once the deposit is in. */
  rigid: boolean;
  forfeitPlan: ForfeitPlan;
  forfeitSteps: number;
  forfeitPct: number;
  /** What the next missed day would take. */
  nextMissCents: number;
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
  kind: "chat" | "checkin" | "feedback" | "followup" | "warning";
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
  /** When the user said they were on it. */
  startedAt: string | null;
  /** How often it was snoozed since it was last started or moved. */
  snoozedCount: number;
}

export type CheckInAction = "on_it" | "done" | "more" | "snooze" | "later" | "keep" | "start_day";

/** Something to ask or tell the user at a certain moment, on whatever device they have with them. */
export interface CheckInView {
  /** Changes whenever the time does, so a device never shows the same one twice. */
  id: string;
  at: string;
  /** "sync" shows nothing: it only means the day may look different after that moment. */
  kind: "soon" | "start" | "check" | "goal" | "goal_late" | "rebuilt" | "focus" | "evening" | "news" | "sync";
  title: string;
  body: string;
  /** The page to open on a tap. */
  path: string;
  actions: { id: CheckInAction; label: string }[];
  todoId?: string;
  challengeId?: string;
  taskId?: string;
  rebuildId?: string;
}

export interface DaySettingsView {
  wakeMinutes: number;
  sleepMinutes: number;
  eveningMinutes: number;
  /** Rebuild the rest of the day when something is missed. */
  autoReplan: boolean;
  /** Ask "are you on it?" when something is due to start. */
  checkIns: boolean;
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
  /** The goal task that comes before everything else today. */
  goal: { title: string; dueLabel: string; atStakeCents: number } | null;
}

export interface AffirmationView {
  id: string;
  body: string;
  /** How many times a day, 0 for no goal. */
  dailyGoal: number;
  today: number;
  total: number;
  /** The latest sets of taps counted in `today`, by the names the devices gave them. */
  batches?: string[];
}

export interface FocusSessionView {
  id: string;
  title: string;
  todoId: string | null;
  plannedMinutes: number;
  startedAt: string;
  endsAt: string;
  slips: { id: string; label: string; minutes: number; at: string }[];
}

/** Something on the no-go list, with what it did in the last 30 days. */
export interface NoGoView {
  id: string;
  label: string;
  /** What the user will do about it, in their own words. */
  instead: string;
  times: number;
  minutesLost: number;
  /** The hours it mostly happens in, on the user's clock. */
  hours: [number, number] | null;
  usually: string | null;
  /** False once it hasn't happened for 30 days, so nobody is warned about it any more. */
  active: boolean;
  createdAt: string;
}

export interface FocusView {
  session: FocusSessionView | null;
  noGo: NoGoView[];
  /** The last 7 days. */
  week: { sessions: number; minutes: number; lost: number };
}

export interface FocusResult {
  minutes: number;
  lost: number;
  slips: number;
  feedback: string;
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
export type CoachProvider = "gemini" | "aws" | "openai" | "anthropic" | "builtin";

/** Whether someone lets the coach's AI read what they write. "ask" until they answer; "unavailable" when no AI is set up. */
export type AiState = "unavailable" | "ask" | "on" | "off";

export interface PublicConfig {
  appName: string;
  googleWebClientId: string | null;
  googleIosClientId: string | null;
  stripePublishableKey: string | null;
  paymentsLive: boolean;
  /** Stripe's test mode: the payment form works, but no real money moves. */
  paymentsTest: boolean;
  emailLoginEnabled: boolean;
  demoLoginEnabled: boolean;
  coachProvider: CoachProvider;
  voiceEnabled: boolean;
  /** iPhones get check-ins from the server, so they don't have to be set on the phone too. */
  pushEnabled: boolean;
  platformFeePercent: number;
}
