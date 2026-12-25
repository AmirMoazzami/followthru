"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";
import { mutate } from "swr";
import { CHECK_IN_LATE_MS } from "@/lib/check-in-buttons";
import { api, errorMessage } from "@/lib/client/api";
import { haptic, isNative, localTimezone, remindersEnabled } from "@/lib/client/native";
import { whenLabel } from "@/lib/client/plan";
import type { CheckInAction, CheckInView, TodoView } from "@/lib/types";

const SHOWN_KEY = "ft_check_ins";

function alreadyShown(id: string): boolean {
  try {
    const shown = JSON.parse(sessionStorage.getItem(SHOWN_KEY) ?? "[]") as string[];
    if (shown.includes(id)) return true;
    sessionStorage.setItem(SHOWN_KEY, JSON.stringify([...shown, id].slice(-200)));
  } catch {
    // storage unavailable: a repeated question is better than none
  }
  return false;
}

/** The plan, the goals and what to ask next all hang together, so they refresh together. */
export const refreshDay = () =>
  Promise.all(["/api/todos", "/api/day", "/api/challenges", "/api/day/check-ins", "/api/focus"].map((key) => mutate(key)));

/** Which to-do, goal task or change a tap is about. */
export type About = Partial<Pick<CheckInView, "todoId" | "challengeId" | "taskId" | "rebuildId">>;

export async function act(about: About, action: CheckInAction): Promise<void> {
  const { todoId, challengeId, taskId, rebuildId } = about;
  try {
    const { message } = await api<{ message: string }>("/api/day/act", { body: { action, todoId, challengeId, taskId, rebuildId } });
    void haptic(action === "done" ? "success" : "light");
    toast.success(message);
  } catch (error) {
    toast.error(errorMessage(error));
  }
  await refreshDay();
}

export async function completeTodo(todo: TodoView, done = true): Promise<void> {
  try {
    await api(`/api/todos/${todo.id}`, { method: "PATCH", body: { done } });
  } catch (error) {
    toast.error(errorMessage(error));
  }
  await refreshDay();
}

export async function postponeTodo(todo: TodoView, to: "later" | "tomorrow"): Promise<boolean> {
  try {
    const res = await api<{ todo: TodoView; moved: number }>(`/api/todos/${todo.id}/postpone`, { body: { to } });
    toast.success(`Moved to ${whenLabel(res.todo.scheduledAt, localTimezone(), Date.now())}`, {
      description: res.moved > 0 ? "Lower priority to-dos moved to make room." : undefined,
    });
    await refreshDay();
    return true;
  } catch (error) {
    toast.error(errorMessage(error));
    return false;
  }
}

function show(checkIn: CheckInView, pathname: string) {
  // These screens already ask it themselves, with bigger buttons.
  const onScreen = pathname === "/today" ? ["start", "check", "rebuilt", "focus"] : pathname === "/focus" ? ["focus"] : [];
  if (!onScreen.includes(checkIn.kind)) {
    const [first, second] = checkIn.actions;
    toast(checkIn.title, {
      id: checkIn.todoId ?? checkIn.taskId ?? checkIn.id,
      description: checkIn.body,
      duration: 30_000,
      action: first && { label: first.label, onClick: () => void act(checkIn, first.id) },
      cancel: second && { label: second.label, onClick: () => void act(checkIn, second.id) },
    });
  }
  if (isNative() || typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    const note = new Notification(checkIn.title, { tag: checkIn.id, body: checkIn.body });
    note.onclick = () => window.focus();
  } catch {
    // some mobile browsers only allow notifications from a service worker
  }
}

/** Checks in while the app is open. Phones and watches also ring on their own. */
export function useCheckInPrompts(checkIns: CheckInView[] | undefined) {
  const pathname = usePathname();
  useEffect(() => {
    if (!checkIns) return;
    const check = () => {
      if (!remindersEnabled()) return;
      const now = Date.now();
      for (const c of checkIns) {
        const at = Date.parse(c.at);
        if (at > now || at <= now - CHECK_IN_LATE_MS || c.kind === "sync" || c.kind === "news") continue;
        if (!alreadyShown(c.id)) show(c, pathname);
      }
    };
    check();
    const timer = setInterval(check, 15_000);
    return () => clearInterval(timer);
  }, [checkIns, pathname]);
}
