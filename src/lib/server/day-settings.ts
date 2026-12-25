import "server-only";
import { DateTime } from "luxon";
import { z } from "zod";
import type { DayWindow } from "@/lib/planner";
import type { DaySettingsView } from "@/lib/types";
import { iso, sql } from "./db";
import { HttpError } from "./http";

export interface Person {
  id: string;
  timezone: string;
}

const minuteOfDay = z.number().int().min(0).max(1439);

/** A link to a playlist in a music app. Only https links to services people actually use. */
const musicUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => {
    if (v === "") return true;
    const host = URL.canParse(v) && new URL(v).protocol === "https:" ? new URL(v).hostname : "";
    return /^(open\.spotify\.com|spotify\.link|music\.apple\.com|music\.youtube\.com|(www\.)?youtube\.com|youtu\.be)$/.test(host);
  }, "Paste a link from Spotify, Apple Music or YouTube");

export const daySettingsSchema = z
  .object({
    wakeMinutes: minuteOfDay,
    sleepMinutes: minuteOfDay,
    eveningMinutes: minuteOfDay,
    autoReplan: z.boolean(),
    checkIns: z.boolean(),
    wakeAlarm: z.boolean(),
    wakeMusicUrl: musicUrl,
    quietPhone: z.enum(["off", "high", "all"]),
  })
  .partial();

type Row = {
  wake_minutes: number;
  sleep_minutes: number;
  evening_minutes: number;
  auto_replan: boolean;
  check_ins: boolean;
  wake_alarm: boolean;
  wake_music_url: string;
  quiet_phone: string;
};

export async function getDaySettings(userId: string): Promise<DaySettingsView> {
  await sql("insert into day_settings (user_id) values ($1) on conflict do nothing", [userId]);
  const [r] = await sql<Row>("select * from day_settings where user_id = $1", [userId]);
  return {
    wakeMinutes: r.wake_minutes,
    sleepMinutes: r.sleep_minutes,
    eveningMinutes: r.evening_minutes,
    autoReplan: r.auto_replan,
    checkIns: r.check_ins,
    wakeAlarm: r.wake_alarm,
    wakeMusicUrl: r.wake_music_url,
    quietPhone: r.quiet_phone === "high" || r.quiet_phone === "all" ? r.quiet_phone : "off",
  };
}

export async function updateDaySettings(userId: string, input: z.infer<typeof daySettingsSchema>): Promise<DaySettingsView> {
  const next = { ...(await getDaySettings(userId)), ...input };
  if (next.sleepMinutes - next.wakeMinutes < 240) {
    throw new HttpError(400, "Leave at least 4 hours between waking up and winding down.");
  }
  await sql(
    `update day_settings set wake_minutes = $2, sleep_minutes = $3, evening_minutes = $4, auto_replan = $5,
            wake_alarm = $6, wake_music_url = $7, quiet_phone = $8, check_ins = $9 where user_id = $1`,
    [userId, next.wakeMinutes, next.sleepMinutes, next.eveningMinutes, next.autoReplan, next.wakeAlarm, next.wakeMusicUrl, next.quietPhone, next.checkIns],
  );
  return next;
}

export function local(now: Date, zone: string) {
  const t = DateTime.fromJSDate(now, { zone });
  return { date: t.toISODate()!, minutes: t.hour * 60 + t.minute, startOfDay: t.startOf("day").toMillis(), endOfDay: t.endOf("day").toMillis() };
}

export async function dayStartedAt(user: Person, now: Date): Promise<string | null> {
  const [row] = await sql<{ started_at: unknown }>("select started_at from day_starts where user_id = $1 and local_date = $2", [
    user.id,
    local(now, user.timezone).date,
  ]);
  return iso(row?.started_at);
}

export async function dayWindow(user: Person, now: Date): Promise<DayWindow> {
  const [settings, startedAt] = await Promise.all([getDaySettings(user.id), dayStartedAt(user, now)]);
  return {
    startMinutes: settings.wakeMinutes,
    endMinutes: settings.sleepMinutes,
    ...(startedAt ? { openFrom: Date.parse(startedAt) } : {}),
  };
}
