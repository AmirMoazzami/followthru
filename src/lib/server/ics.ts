import "server-only";
import { DateTime } from "luxon";
import { formatMoney } from "@/lib/format";
import type { ChallengeView } from "@/lib/types";

function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function fold(line: string): string {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    parts.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  parts.push(rest);
  return parts.join("\r\n");
}

function stamp(dt: DateTime): string {
  return dt.toUTC().toFormat("yyyyLLdd'T'HHmmss'Z'");
}

/** One event per remaining deadline, in UTC, so every calendar app gets DST and rest days right. */
export function buildIcs(view: ChallengeView): string {
  const now = DateTime.fromISO(view.effectiveNow);
  const reminderByTask = new Map(view.tasks.map((t) => [t.id, Math.max(t.remindMinutes, 15)]));
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Advizion//FollowThru//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(`FollowThru: ${view.title}`)}`,
  ];
  for (const day of view.calendar) {
    for (const task of day.tasks) {
      const due = DateTime.fromISO(task.dueAt);
      if (due <= now || task.status === "excused") continue;
      const lead = reminderByTask.get(task.taskId) ?? 30;
      const description =
        task.kind === "coach"
          ? "Open FollowThru and check in with your coach."
          : `Check in on FollowThru before ${task.dueLabel}.${view.latePenaltyCents > 0 ? ` Late costs ${formatMoney(view.latePenaltyCents)}.` : ""}`;
      lines.push(
        "BEGIN:VEVENT",
        `UID:${task.taskId}-${day.date}@followthru`,
        `DTSTAMP:${stamp(now)}`,
        `DTSTART:${stamp(due.minus({ minutes: lead }))}`,
        `DTEND:${stamp(due)}`,
        `SUMMARY:${escapeText(`${task.title} (due ${task.dueLabel})`)}`,
        `DESCRIPTION:${escapeText(`${description} Goal: ${view.title}, day ${day.index + 1} of ${view.days}.`)}`,
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeText(`${task.title} is due at ${task.dueLabel}`)}`,
        "TRIGGER:PT0M",
        "END:VALARM",
        "END:VEVENT",
      );
    }
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
