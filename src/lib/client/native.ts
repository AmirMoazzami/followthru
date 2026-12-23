"use client";

import { Capacitor } from "@capacitor/core";
import { formatMoney } from "@/lib/format";
import type { ChallengeView, PublicConfig, TodoView } from "@/lib/types";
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
      const fallback = data?.kind?.startsWith("todo_") ? "/plan" : "/inbox";
      window.location.href = data?.challengeId ? `/goals/${data.challengeId}` : fallback;
    });
    await PushNotifications.register();
    return "granted";
  } catch {
    return "unavailable";
  }
}

let alarmQueue: Promise<unknown> = Promise.resolve();

/** Replaces all on-device alarms. Runs one at a time, so overlapping calls can't leave stale ones. */
export function scheduleAlarms(challenges: ChallengeView[], todos: TodoView[]): Promise<number> {
  const run = alarmQueue.then(() => replaceAlarms(challenges, todos));
  alarmQueue = run;
  return run;
}

/**
 * Schedules on-device alarms before each deadline and to-do for the next 7 days.
 * iOS keeps at most 64 pending local notifications, so this stays under that.
 */
async function replaceAlarms(challenges: ChallengeView[], todos: TodoView[]): Promise<number> {
  if (!isNative()) return 0;
  try {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    }
    if (!remindersEnabled()) return 0;
    if (!(await allowLocalAlarms())) return 0;
    if (nativePlatform() === "android") {
      await LocalNotifications.createChannel({
        id: "followthru-alarms",
        name: "Deadline alarms",
        description: "Alarms before your FollowThru deadlines",
        importance: 5,
        visibility: 1,
        vibration: true,
      });
    }
    const now = Date.now();
    const horizon = now + 7 * 86_400_000;
    const notifications = [];
    let id = 1000;
    for (const c of challenges) {
      if (c.status !== "active") continue;
      const lead = new Map(c.tasks.map((t) => [t.id, t.remindMinutes]));
      const offsetMs = c.clockOffsetMinutes * 60_000;
      for (const day of c.calendar) {
        for (const t of day.tasks) {
          const minutes = lead.get(t.taskId) ?? 0;
          if (t.status !== "upcoming" || minutes <= 0) continue;
          const at = Date.parse(t.dueAt) - offsetMs - minutes * 60_000;
          if (at <= now || at > horizon) continue;
          notifications.push({
            id: id++,
            title: t.kind === "coach" ? "Coach check-in due soon" : `${t.title}: due ${t.dueLabel}`,
            body: `${formatMoney(c.atStakeCents)} of your deposit is at risk. Check in on time.`,
            schedule: { at: new Date(at), allowWhileIdle: true },
            channelId: "followthru-alarms",
            extra: { challengeId: c.id },
          });
        }
      }
    }
    for (const todo of todos) {
      if (todo.status !== "open" || todo.remindMinutes <= 0) continue;
      const at = Date.parse(todo.scheduledAt) - todo.remindMinutes * 60_000;
      if (at <= now || at > horizon) continue;
      notifications.push({
        id: id++,
        title: todo.title,
        body: `Starts in ${todo.remindMinutes} minutes. Can't do it then? Open FollowThru to move it.`,
        schedule: { at: new Date(at), allowWhileIdle: true },
        channelId: "followthru-alarms",
        extra: { todoId: todo.id },
      });
    }
    const batch = notifications.sort((a, b) => a.schedule.at.getTime() - b.schedule.at.getTime()).slice(0, 60);
    if (batch.length > 0) await LocalNotifications.schedule({ notifications: batch });
    return batch.length;
  } catch {
    return 0;
  }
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
