"use client";

import { Capacitor, registerPlugin } from "@capacitor/core";
import { formatMoney } from "@/lib/format";
import type { ChallengeView, DayView, PublicConfig, TodoView } from "@/lib/types";
import { api } from "./api";

const PUSH_TOKEN_KEY = "ft_push_token";
const REMINDERS_KEY = "ft_reminders";

export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

export function nativePlatform(): "ios" | "android" | "web" {
  const platform = Capacitor.getPlatform();
  return platform === "ios" || platform === "android" ? platform : "web";
}

export function storedPushToken(): string | null {
  try {
    return localStorage.getItem(PUSH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function remindersEnabled(): boolean {
  try {
    return localStorage.getItem(REMINDERS_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setRemindersEnabled(enabled: boolean) {
  try {
    localStorage.setItem(REMINDERS_KEY, enabled ? "on" : "off");
  } catch {
    // storage unavailable
  }
}

export async function haptic(kind: "success" | "warning" | "light" = "light") {
  if (!isNative()) {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(kind === "success" ? [12, 40, 12] : 10);
    return;
  }
  try {
    const { Haptics, ImpactStyle, NotificationType } = await import("@capacitor/haptics");
    if (kind === "light") await Haptics.impact({ style: ImpactStyle.Light });
    else await Haptics.notification({ type: kind === "success" ? NotificationType.Success : NotificationType.Warning });
  } catch {
    // haptics are best effort
  }
}

/** Native shell setup: status bar, splash screen and the Android back button. */
export async function bootstrapNativeShell(onBack: () => void) {
  if (!isNative()) return;
  try {
    const [{ StatusBar, Style }, { SplashScreen }, { App }] = await Promise.all([
      import("@capacitor/status-bar"),
      import("@capacitor/splash-screen"),
      import("@capacitor/app"),
    ]);
    await StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
    if (nativePlatform() === "android") await StatusBar.setBackgroundColor({ color: "#0a0a0b" }).catch(() => undefined);
    await SplashScreen.hide().catch(() => undefined);
    await App.addListener("backButton", ({ canGoBack }) => {
      if (canGoBack) onBack();
      else void App.exitApp();
    });
  } catch {
    // running in a browser without native plugins
  }
}

async function allowLocalAlarms(): Promise<boolean> {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  let permission = await LocalNotifications.checkPermissions();
  if (permission.display !== "granted") permission = await LocalNotifications.requestPermissions();
  return permission.display === "granted";
}

/** Asks to show notifications. iPhones also register for push; Android rings from on-device alarms only. */
export async function registerPush(): Promise<"granted" | "denied" | "unavailable"> {
  if (!isNative()) return "unavailable";
  try {
    if (nativePlatform() === "android") return (await allowLocalAlarms()) ? "granted" : "denied";
    const { PushNotifications } = await import("@capacitor/push-notifications");
    let permission = await PushNotifications.checkPermissions();
    if (permission.receive === "prompt" || permission.receive === "prompt-with-rationale") {
      permission = await PushNotifications.requestPermissions();
    }
    if (permission.receive !== "granted") return "denied";
    await PushNotifications.removeAllListeners();
    await PushNotifications.addListener("registration", ({ value }) => {
      try {
        localStorage.setItem(PUSH_TOKEN_KEY, value);
      } catch {
        // ignore
      }
      void api("/api/push/register", { body: { token: value, platform: nativePlatform() } }).catch(() => undefined);
    });
    await PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
      const data = notification.data as { challengeId?: string; kind?: string } | undefined;
      const kind = data?.kind ?? "";
      const fallback = kind.startsWith("todo_") || kind === "day_rebuilt" ? "/plan" : kind.startsWith("coach_") ? "/coach" : "/inbox";
      window.location.href = data?.challengeId ? `/goals/${data.challengeId}` : fallback;
    });
    await PushNotifications.register();
    return "granted";
  } catch {
    return "unavailable";
  }
}

/** Android only: Do Not Disturb during time boxes, and an alarm that rings on silent. Lives in the app's own code. */
interface PhoneQuietPlugin {
  status(): Promise<{ granted: boolean }>;
  openSettings(): Promise<void>;
  /** Replaces all planned quiet times. An empty list ends any that is on. */
  schedule(options: { windows: { start: number; end: number }[] }): Promise<void>;
  prepareWakeChannel(): Promise<void>;
}
const PhoneQuiet = registerPlugin<PhoneQuietPlugin>("PhoneQuiet");

export const canQuietPhone = () => nativePlatform() === "android" && Capacitor.isPluginAvailable("PhoneQuiet");

export async function quietAllowed(): Promise<boolean> {
  return canQuietPhone() && (await PhoneQuiet.status()).granted;
}

export async function askToQuiet(): Promise<void> {
  if (canQuietPhone()) await PhoneQuiet.openSettings();
}

/** Opens a playlist in the music app. Call it straight from a tap, or browsers block it. */
export function openMusic(url: string) {
  // On Android, leaving for another site hands the link to the app that owns it and keeps ours in place.
  if (nativePlatform() === "android") window.location.href = url;
  else window.open(url, "_blank", isNative() ? undefined : "noopener,noreferrer");
}

export interface PhonePlan {
  challenges: ChallengeView[];
  todos: TodoView[];
  day: DayView | null;
}

const MAX_PENDING = 60;
const DAY_MS = 86_400_000;
/** Minutes after waking time. It keeps ringing until the day is started. */
const WAKE_RINGS = [0, 1, 2, 4, 7, 10];

/** Clock time on a coming day, right across daylight saving changes too. */
const atMinutes = (daysAhead: number, minutes: number) => {
  const day = new Date();
  day.setDate(day.getDate() + daysAhead);
  return day.setHours(0, minutes, 0, 0);
};

/** When to ring for the next week: insistently for two mornings, once for the rest in case the app isn't opened. */
export function wakeTimes(day: DayView, now: number): number[] {
  if (!day.settings.wakeAlarm) return [];
  return Array.from({ length: 7 }, (_, d) => d)
    .filter((d) => d > 0 || !day.startedAt)
    .flatMap((d) => WAKE_RINGS.slice(0, d < 2 ? undefined : 1).map((m) => atMinutes(d, day.settings.wakeMinutes + m)))
    .filter((at) => at > now);
}

export function quietWindows(day: DayView, todos: TodoView[], now: number): { start: number; end: number }[] {
  const { quietPhone } = day.settings;
  if (quietPhone === "off") return [];
  return todos
    .filter((t) => t.status === "open" && (quietPhone === "all" || t.priority === 1))
    .map((t) => ({ start: Date.parse(t.scheduledAt), end: Date.parse(t.scheduledAt) + t.durationMinutes * 60_000 }))
    .filter((w) => w.end > now && w.start < now + 7 * DAY_MS);
}

let alarmQueue: Promise<unknown> = Promise.resolve();

/** Replaces all on-device alarms. Runs one at a time, so overlapping calls can't leave stale ones. */
export function scheduleAlarms(plan: PhonePlan): Promise<number> {
  const run = alarmQueue.then(() => replaceAlarms(plan));
  alarmQueue = run;
  return run;
}

type Alarm = {
  id: number;
  title: string;
  body: string;
  schedule: { at: Date; allowWhileIdle: true };
  channelId: string;
  actionTypeId?: string;
  extra: Record<string, string>;
};

/**
 * Schedules everything this phone should ring for in the next 7 days.
 * iOS keeps at most 64 pending local notifications, so this stays under that.
 */
async function replaceAlarms({ challenges, todos, day }: PhonePlan): Promise<number> {
  if (!isNative()) return 0;
  try {
    const now = Date.now();
    if (canQuietPhone()) {
      await PhoneQuiet.schedule({ windows: day ? quietWindows(day, todos, now) : [] }).catch(() => undefined);
    }
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    }
    const alarms: Alarm[] = [];
    const add = (at: number, alarm: Omit<Alarm, "id" | "schedule" | "channelId">, channelId = "followthru-alarms") => {
      if (at <= now || at > now + 7 * DAY_MS) return;
      alarms.push({ ...alarm, id: 1000 + alarms.length, schedule: { at: new Date(at), allowWhileIdle: true }, channelId });
    };

    const wakes = day ? wakeTimes(day, now) : [];
    for (const at of wakes) {
      add(at, { title: "Time to get up", body: "Tap to start your day. It keeps ringing until you do.", actionTypeId: "wake", extra: { kind: "wake" } }, "followthru-wake");
    }
    if (remindersEnabled()) {
      for (const c of challenges) {
        if (c.status !== "active") continue;
        const lead = new Map(c.tasks.map((t) => [t.id, t.remindMinutes]));
        const offsetMs = c.clockOffsetMinutes * 60_000;
        for (const t of c.calendar.flatMap((d) => d.tasks)) {
          const minutes = lead.get(t.taskId) ?? 0;
          if (t.status !== "upcoming" || minutes <= 0) continue;
          add(Date.parse(t.dueAt) - offsetMs - minutes * 60_000, {
            title: t.kind === "coach" ? "Coach check-in due soon" : `${t.title}: due ${t.dueLabel}`,
            body: `${formatMoney(c.atStakeCents)} of your deposit is at risk. Check in on time.`,
            extra: { challengeId: c.id },
          });
        }
      }
      for (const todo of todos) {
        if (todo.status !== "open" || todo.remindMinutes <= 0) continue;
        const start = Date.parse(todo.scheduledAt);
        add(start - todo.remindMinutes * 60_000, {
          title: todo.title,
          body: `Starts in ${todo.remindMinutes} minutes. Can't do it then? Open FollowThru to move it.`,
          extra: { todoId: todo.id },
        });
        add(start + todo.durationMinutes * 60_000, {
          title: `Did you do it? ${todo.title}`,
          body: "Mark it done, take 15 more minutes, or let me move it.",
          actionTypeId: "todo-check",
          extra: { todoId: todo.id },
        });
      }
      if (day) {
        for (const d of [0, 1, 2]) {
          add(atMinutes(d, day.settings.eveningMinutes), {
            title: "Plan your next day",
            body: "Say how today went and what tomorrow needs. Your plan is ready when you wake up.",
            extra: { kind: "evening" },
          });
        }
      }
    }
    if (alarms.length === 0 || !(await allowLocalAlarms())) return 0;

    await LocalNotifications.registerActionTypes({
      types: [
        { id: "wake", actions: [{ id: "start", title: "Start my day", foreground: true }] },
        {
          id: "todo-check",
          actions: [
            { id: "done", title: "Did it", foreground: true },
            { id: "more", title: "15 more min", foreground: true },
            { id: "later", title: "Not now", foreground: true },
          ],
        },
      ],
    });
    if (nativePlatform() === "android") {
      await LocalNotifications.createChannel({
        id: "followthru-alarms",
        name: "Deadline alarms",
        description: "Alarms before your FollowThru deadlines",
        importance: 5,
        visibility: 1,
        vibration: true,
      });
      if (wakes.length > 0 && canQuietPhone()) await PhoneQuiet.prepareWakeChannel();
    }
    // Waking up always fits. The nearest of everything else fills what is left.
    const soonest = (a: Alarm, b: Alarm) => a.schedule.at.getTime() - b.schedule.at.getTime();
    const wake = alarms.filter((a) => a.extra.kind === "wake");
    const batch = [...wake, ...alarms.filter((a) => a.extra.kind !== "wake").sort(soonest).slice(0, MAX_PENDING - wake.length)];
    await LocalNotifications.schedule({ notifications: batch });
    return batch.length;
  } catch {
    return 0;
  }
}

export interface PhoneEvents {
  onWake: () => void;
  onAnswer: (todoId: string, answer: "done" | "more" | "later") => void;
  onOpen: (path: string) => void;
  /** Google sent the user back from connecting their calendar. */
  onCalendar: (code: string, state: string) => void;
}

/** What to do when someone taps an alarm or comes back from Google. Returns a way to stop listening. */
export function listenToPhone(events: PhoneEvents): () => void {
  if (!isNative()) return () => undefined;
  const handles: { remove: () => Promise<void> }[] = [];
  let stopped = false;
  const keep = (handle: { remove: () => Promise<void> }) => {
    if (stopped) void handle.remove();
    else handles.push(handle);
  };
  void (async () => {
    const [{ LocalNotifications }, { App }] = await Promise.all([import("@capacitor/local-notifications"), import("@capacitor/app")]);
    keep(
      await LocalNotifications.addListener("localNotificationActionPerformed", ({ actionId, notification }) => {
        const extra = (notification.extra ?? {}) as { kind?: string; todoId?: string; challengeId?: string };
        if (extra.kind === "wake") events.onWake();
        else if (extra.todoId && (actionId === "done" || actionId === "more" || actionId === "later")) events.onAnswer(extra.todoId, actionId);
        else if (extra.kind === "evening") events.onOpen("/plan?tab=journal");
        else events.onOpen(extra.challengeId ? `/goals/${extra.challengeId}` : "/today");
      }),
    );
    keep(
      await App.addListener("appUrlOpen", ({ url }) => {
        const link = URL.canParse(url) ? new URL(url) : null;
        const code = link?.searchParams.get("code");
        const state = link?.searchParams.get("state");
        if (link?.protocol !== "com.advizion.followthru:" || link.host !== "connect" || !code || !state) return;
        void import("@capacitor/browser").then(({ Browser }) => Browser.close()).catch(() => undefined);
        events.onCalendar(code, state);
      }),
    );
  })().catch(() => undefined);
  return () => {
    stopped = true;
    for (const handle of handles) void handle.remove();
  };
}

export async function sendTestAlarm(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    if (!(await allowLocalAlarms())) return false;
    await LocalNotifications.schedule({
      notifications: [
        {
          id: 999,
          title: "This is your FollowThru alarm",
          body: "You'll get one of these before every deadline.",
          schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true },
          channelId: nativePlatform() === "android" ? "followthru-alarms" : undefined,
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

export async function nativeGoogleIdToken(config: PublicConfig): Promise<string> {
  const { SocialLogin } = await import("@capgo/capacitor-social-login");
  await SocialLogin.initialize({
    google: {
      webClientId: config.googleWebClientId ?? undefined,
      iOSClientId: config.googleIosClientId ?? undefined,
      mode: "online",
    },
  });
  const { result } = await SocialLogin.login({ provider: "google", options: { scopes: ["email", "profile"] } });
  const idToken = "idToken" in result ? result.idToken : null;
  if (!idToken) throw new Error("Google didn't return an ID token.");
  return idToken;
}

export async function openExternal(url: string) {
  if (isNative()) {
    try {
      const { Browser } = await import("@capacitor/browser");
      await Browser.open({ url });
      return;
    } catch {
      // fall through to the web behaviour
    }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export function localTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}
