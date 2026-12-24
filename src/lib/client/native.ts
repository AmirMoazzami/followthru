"use client";

import { Capacitor, registerPlugin } from "@capacitor/core";
import { CHECK_IN_BUTTONS, CHECK_IN_LABELS, categoryOf, isCheckInAction } from "@/lib/check-in-buttons";
import type { CheckInAction, CheckInView, DayView, FocusSessionView, PublicConfig, TodoView } from "@/lib/types";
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
    await StatusBar.setStyle({ style: Style.Light }).catch(() => undefined);
    if (nativePlatform() === "android") await StatusBar.setBackgroundColor({ color: "#f6f7f3" }).catch(() => undefined);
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

let tokenListener: { remove: () => Promise<void> } | null = null;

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
    await tokenListener?.remove();
    tokenListener = await PushNotifications.addListener("registration", ({ value }) => {
      try {
        localStorage.setItem(PUSH_TOKEN_KEY, value);
      } catch {
        // ignore
      }
      void api("/api/push/register", { body: { token: value, platform: nativePlatform() } }).catch(() => undefined);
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

/**
 * Android only: rings each check-in with the app closed, looks at the day again first, and sends the
 * tapped button without opening the app. Android has no push here, so this is what replaces it.
 */
interface PhoneDayPlugin {
  /** Replaces the list. What is already due counts as seen, because the app is open. */
  sync(options: { origin: string; checkIns: CheckInView[] }): Promise<void>;
  clear(): Promise<void>;
}
const PhoneDay = registerPlugin<PhoneDayPlugin>("PhoneDay");
const phoneChecksIn = () => nativePlatform() === "android" && Capacitor.isPluginAvailable("PhoneDay");

/** Opens a playlist in the music app. Call it straight from a tap, or browsers block it. */
export function openMusic(url: string) {
  // On Android, leaving for another site hands the link to the app that owns it and keeps ours in place.
  if (nativePlatform() === "android") window.location.href = url;
  else window.open(url, "_blank", isNative() ? undefined : "noopener,noreferrer");
}

export interface PhonePlan {
  todos: TodoView[];
  day: DayView | null;
  checkIns: CheckInView[];
  focus: FocusSessionView | null;
  /** The server sends an iPhone its check-ins, so they don't ring twice. */
  pushEnabled: boolean;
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

export function quietWindows(day: DayView, todos: TodoView[], focus: FocusSessionView | null, now: number): { start: number; end: number }[] {
  const { quietPhone } = day.settings;
  if (quietPhone === "off") return [];
  const boxes = todos
    .filter((t) => t.status === "open" && (quietPhone === "all" || t.priority === 1))
    // A minute in, so "are you on it?" still gets through.
    .map((t) => ({ start: Date.parse(t.scheduledAt) + 60_000, end: Date.parse(t.scheduledAt) + t.durationMinutes * 60_000 }));
  // A focus block is always worth the quiet, and there's nothing to ask at its start.
  if (focus) boxes.push({ start: Date.parse(focus.startedAt), end: Date.parse(focus.endsAt) });
  return boxes.filter((w) => w.end > now && w.start < now + 7 * DAY_MS);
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
async function replaceAlarms({ todos, day, checkIns, focus, pushEnabled }: PhonePlan): Promise<number> {
  if (!isNative()) return 0;
  try {
    const now = Date.now();
    if (canQuietPhone()) {
      await PhoneQuiet.schedule({ windows: day ? quietWindows(day, todos, focus, now) : [] }).catch(() => undefined);
    }
    if (phoneChecksIn()) {
      if (remindersEnabled() && checkIns.length > 0) await PhoneDay.sync({ origin: window.location.origin, checkIns });
      else await PhoneDay.clear();
    }
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    await LocalNotifications.registerActionTypes({
      types: [
        { id: "wake", actions: [{ id: "start", title: CHECK_IN_LABELS.start_day, foreground: true }] },
        ...Object.values(CHECK_IN_BUTTONS).map((ids: CheckInAction[]) => ({
          id: categoryOf(ids),
          actions: ids.map((id) => ({ id, title: CHECK_IN_LABELS[id], foreground: true })),
        })),
      ],
    });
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
    if (remindersEnabled() && !phoneChecksIn()) {
      const pushed = pushEnabled && storedPushToken() !== null;
      for (const c of checkIns) {
        if (c.kind === "sync" || c.kind === "news" || c.kind === "rebuilt" || (pushed && c.kind !== "evening")) continue;
        const { path, todoId, challengeId, taskId } = c;
        add(Date.parse(c.at), {
          title: c.title,
          body: c.body,
          ...(c.actions.length > 0 ? { actionTypeId: categoryOf(c.actions.map((a) => a.id)) } : {}),
          extra: Object.fromEntries(Object.entries({ path, todoId, challengeId, taskId }).filter((e): e is [string, string] => e[1] !== undefined)),
        });
      }
    }
    if ((alarms.length === 0 && checkIns.length === 0) || !(await allowLocalAlarms())) return 0;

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
    if (alarms.length === 0) return 0;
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
  /** A button on a check-in. `about` says which to-do, goal or change it belongs to. */
  onAct: (action: CheckInAction, about: Record<string, string>) => void;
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
    const tapped = (actionId: string, data: unknown) => {
      const extra = (data ?? {}) as Record<string, string>;
      if (extra.kind === "wake" || actionId === "start_day") events.onWake();
      else if (isCheckInAction(actionId)) events.onAct(actionId, extra);
      else events.onOpen(extra.path || (extra.challengeId ? `/goals/${extra.challengeId}` : "/today"));
    };
    keep(await LocalNotifications.addListener("localNotificationActionPerformed", ({ actionId, notification }) => tapped(actionId, notification.extra)));
    if (nativePlatform() === "ios") {
      const { PushNotifications } = await import("@capacitor/push-notifications");
      keep(await PushNotifications.addListener("pushNotificationActionPerformed", ({ actionId, notification }) => tapped(actionId, notification.data)));
    }
    const opened = (url: string) => {
      const link = URL.canParse(url) ? new URL(url) : null;
      if (link?.protocol !== "com.advizion.followthru:") return;
      if (link.host === "wake") return events.onWake();
      const path = link.searchParams.get("path");
      if (link.host === "open" && path?.startsWith("/") && !path.startsWith("//")) return events.onOpen(path);
      const code = link.searchParams.get("code");
      const state = link.searchParams.get("state");
      if (link.host !== "connect" || !code || !state) return;
      void import("@capacitor/browser").then(({ Browser }) => Browser.close()).catch(() => undefined);
      events.onCalendar(code, state);
    };
    keep(await App.addListener("appUrlOpen", ({ url }) => opened(url)));
    // An Android check-in that had to start the app first. Reloading the page must not follow it again.
    const launch = nativePlatform() === "android" ? (await App.getLaunchUrl())?.url : undefined;
    if (launch && /^com\.advizion\.followthru:\/\/(open|wake)/.test(launch) && sessionStorage.getItem("ft_launch") !== launch) {
      sessionStorage.setItem("ft_launch", launch);
      opened(launch);
    }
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
