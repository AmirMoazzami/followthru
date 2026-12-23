import "server-only";
import type { DayView } from "@/lib/types";
import { syncCalendarIfDue } from "./google-calendar";
import { coachSays, giveFeedback } from "./coach-chat";
import { dayStartedAt, getDaySettings, local, type Person } from "./day-settings";
import { sql } from "./db";
import { takeFollowUp } from "./memories";
import { notify } from "./notify";
import { catchUp } from "./todos";

type User = Person & { name: string };

/** The coach checks on a struggle this long after the day's first hour, not at the crack of dawn. */
const FOLLOW_UP_AFTER_WAKE = 180;

export async function dayView(user: Person, now = new Date()): Promise<DayView> {
  const [settings, startedAt] = await Promise.all([getDaySettings(user.id), dayStartedAt(user, now)]);
  return { settings, startedAt };
}

/** True for the one caller that gets to do today's round, however many tabs and timers ask. */
async function claim(userId: string, column: "last_feedback_on" | "last_followup_on", date: string): Promise<boolean> {
  const rows = await sql(`update day_settings set ${column} = $2 where user_id = $1 and ${column} is distinct from $2 returning user_id`, [userId, date]);
  return rows.length > 0;
}

async function eveningFeedback(user: User, now: Date): Promise<boolean> {
  const settings = await getDaySettings(user.id);
  const { date, minutes, startOfDay, endOfDay } = local(now, user.timezone);
  if (minutes < settings.eveningMinutes) return false;
  const [{ busy }] = await sql<{ busy: boolean }>(
    `select exists (select 1 from todos where user_id = $1 and (done_at >= $2 or (status = 'open' and scheduled_at <= $3)))
         or exists (select 1 from challenges where user_id = $1 and status = 'active') as busy`,
    [user.id, new Date(startOfDay), new Date(endOfDay)],
  );
  if (!busy || !(await claim(user.id, "last_feedback_on", date))) return false;
  await giveFeedback(user, now);
  await notify({
    userId: user.id,
    kind: "coach_feedback",
    title: "How did today go?",
    body: "Your coach has today's feedback. Then say what tomorrow needs, and it gets planned for you.",
  });
  return true;
}

async function followUp(user: User, now: Date): Promise<boolean> {
  const settings = await getDaySettings(user.id);
  const { date, minutes } = local(now, user.timezone);
  if (minutes < Math.min(settings.wakeMinutes + FOLLOW_UP_AFTER_WAKE, settings.eveningMinutes) || minutes >= settings.sleepMinutes) return false;
  const [due] = await sql("select 1 from memories where user_id = $1 and kind = 'struggle' and resolved_at is null and follow_up_on <= $2 limit 1", [user.id, date]);
  if (!due || !(await claim(user.id, "last_followup_on", date))) return false;
  const struggle = await takeFollowUp(user, now);
  if (!struggle) return false;
  await coachSays(user.id, "followup", `Checking in on something you told me: "${struggle.body}"\nHow is it today? Better, the same or worse?`, now);
  // What it is about stays inside the app, off the lock screen.
  await notify({ userId: user.id, kind: "coach_followup", title: "Your coach is checking in", body: "It's about something you mentioned. Open the chat to answer." });
  return true;
}

/** Keeps one person's day on track. Runs every minute from the server's timer, and while the app is open. */
export async function lookAfter(user: User, now = new Date()) {
  const calendar = await syncCalendarIfDue(user, now);
  const rebuilt = await catchUp(user, now);
  const checkedIn = await followUp(user, now);
  const feedback = await eveningFeedback(user, now);
  return { rebuilt, checkedIn, feedback, calendar };
}

export async function lookAfterEveryone(now = new Date()): Promise<number> {
  const people = await sql<User>(
    `select u.id, u.name, u.timezone from users u
      where exists (select 1 from sessions s where s.user_id = u.id and s.last_used_at > $1::timestamptz - interval '3 days')
      limit 5000`,
    [now],
  );
  let rebuilt = 0;
  for (const user of people) {
    try {
      if ((await lookAfter(user, now)).rebuilt) rebuilt += 1;
    } catch (error) {
      console.error(`[day] ${user.id} failed: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }
  return rebuilt;
}
