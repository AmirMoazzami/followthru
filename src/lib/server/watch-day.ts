import "server-only";
import { DateTime } from "luxon";
import { isNight } from "@/lib/plan-hours";
import { dayStartedAt, getDaySettings, local, type Person } from "./day-settings";
import { listTodos } from "./todos";

/** The day on the wrist. Separate from the goals payload in docs/watch-api.md; see docs/watch-day-api.md. */
export async function watchDay(user: Person, message = "", now = new Date()) {
  const [todos, startedAt, settings] = await Promise.all([listTodos(user, now), dayStartedAt(user, now), getDaySettings(user.id)]);
  const { endOfDay, minutes } = local(now, user.timezone);
  const clock = (ms: number) => DateTime.fromMillis(ms, { zone: user.timezone }).toFormat("h:mm a");
  return {
    serverTime: now.toISOString(),
    // Nobody means to start the day at 1 AM, so the button waits for the morning.
    started: startedAt !== null || isNight(minutes, settings.wakeMinutes),
    message,
    wakeAt: settings.wakeAlarm ? nextWake(settings.wakeMinutes, startedAt !== null, user.timezone, now) : null,
    todos: todos
      .filter((t) => t.status === "open" && Date.parse(t.scheduledAt) <= endOfDay)
      .map((t) => {
        const start = Date.parse(t.scheduledAt);
        const end = start + t.durationMinutes * 60_000;
        return {
          id: t.id,
          title: t.title,
          startAt: t.scheduledAt,
          endAt: new Date(end).toISOString(),
          timeLabel: `${clock(start)} - ${clock(end)}`,
          priority: t.priority,
        };
      }),
    doneCount: todos.filter((t) => t.status === "done").length,
  };
}

function nextWake(wakeMinutes: number, started: boolean, zone: string, now: Date): string {
  const at = DateTime.fromJSDate(now, { zone }).startOf("day").set({ hour: Math.floor(wakeMinutes / 60), minute: wakeMinutes % 60 });
  return (started || at.toMillis() <= now.getTime() ? at.plus({ days: 1 }) : at).toUTC().toISO()!;
}
