"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { mutate } from "swr";
import { api, errorMessage } from "@/lib/client/api";
import { isNative, localTimezone, remindersEnabled } from "@/lib/client/native";
import { clockLabel, whenLabel } from "@/lib/client/plan";
import type { TodoView } from "@/lib/types";

const SHOWN_KEY = "ft_todo_reminders";
const OVERDUE_WINDOW_MS = 60 * 60_000;

function alreadyShown(key: string): boolean {
  try {
    const shown = JSON.parse(sessionStorage.getItem(SHOWN_KEY) ?? "[]") as string[];
    if (shown.includes(key)) return true;
    sessionStorage.setItem(SHOWN_KEY, JSON.stringify([...shown, key].slice(-200)));
  } catch {
    // storage unavailable: a repeated reminder is better than none
  }
  return false;
}

const reminderKey = (todo: TodoView, overdue: boolean) => `${todo.id}:${todo.scheduledAt}:${overdue ? "end" : "start"}`;

const startsSoon = (todo: TodoView, now: number) => {
  const start = Date.parse(todo.scheduledAt);
  return now >= start - todo.remindMinutes * 60_000 && now < start;
};

/** No reminder for a time that was only just chosen and is already about to start. */
export function skipCurrentReminder(todo: TodoView) {
  if (startsSoon(todo, Date.now())) alreadyShown(reminderKey(todo, false));
}

const refresh = () => mutate("/api/todos");

export async function completeTodo(todo: TodoView, done = true): Promise<void> {
  try {
    await api(`/api/todos/${todo.id}`, { method: "PATCH", body: { done } });
  } catch (error) {
    toast.error(errorMessage(error));
  }
  await refresh();
}

export async function postponeTodo(todo: TodoView, to: "later" | "tomorrow"): Promise<boolean> {
  try {
    const res = await api<{ todo: TodoView; moved: number }>(`/api/todos/${todo.id}/postpone`, { body: { to } });
    skipCurrentReminder(res.todo);
    toast.success(`Moved to ${whenLabel(res.todo.scheduledAt, localTimezone(), Date.now())}`, {
      description: res.moved > 0 ? "Lower priority to-dos moved to make room." : undefined,
    });
    await refresh();
    return true;
  } catch (error) {
    toast.error(errorMessage(error));
    return false;
  }
}

function remind(todo: TodoView, overdue: boolean) {
  const title = overdue ? `Did you get to "${todo.title}"?` : `${todo.title} at ${clockLabel(Date.parse(todo.scheduledAt), localTimezone())}`;
  toast(title, {
    id: `todo-${todo.id}`,
    duration: 30_000,
    action: { label: "Done", onClick: () => void completeTodo(todo) },
    cancel: { label: "Can't now", onClick: () => void postponeTodo(todo, "later") },
  });
  if (isNative() || typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    const note = new Notification(title, { tag: todo.id, body: overdue ? "Mark it done or move it. No answer in 15 minutes and your day gets rebuilt around it." : "Can't do it then? Move it." });
    note.onclick = () => window.focus();
  } catch {
    // some mobile browsers only allow notifications from a service worker
  }
}

/** Reminds while the app is open. Phones also get on-device alarms and push. */
export function useTodoReminders(todos: TodoView[] | undefined) {
  useEffect(() => {
    if (!todos) return;
    const check = () => {
      if (!remindersEnabled()) return;
      const now = Date.now();
      for (const todo of todos) {
        if (todo.status !== "open" || todo.remindMinutes <= 0) continue;
        const end = Date.parse(todo.scheduledAt) + todo.durationMinutes * 60_000;
        const overdue = now >= end && now < end + OVERDUE_WINDOW_MS;
        if ((startsSoon(todo, now) || overdue) && !alreadyShown(reminderKey(todo, overdue))) remind(todo, overdue);
      }
    };
    check();
    const timer = setInterval(check, 15_000);
    return () => clearInterval(timer);
  }, [todos]);
}
