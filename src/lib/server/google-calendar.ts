import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { DateTime } from "luxon";
import type { Interval } from "@/lib/planner";
import type { CalendarConnectionView } from "@/lib/types";
import { serverConfig } from "./config";
import type { Person } from "./day-settings";
import { iso, sql } from "./db";
import { HttpError } from "./http";
import { sha256 } from "./ids";
import { deleteTodo, makeWay, updateTodo, type TodoRow } from "./todos";

/** Our own calendar plus free/busy times. Enough to plan around meetings without reading what they are. */
const SCOPES = ["https://www.googleapis.com/auth/calendar.app.created", "https://www.googleapis.com/auth/calendar.freebusy"];
const API = "https://www.googleapis.com/calendar/v3";
const STATE_MINUTES = 10;
const FRESH_MS = 3 * 60_000;
const CHANGED_MS = 20_000;
const LOOK_BACK_MS = 3 * 86_400_000;
const LOOK_AHEAD_MS = 16 * 86_400_000;
const WHOLE_DAY_MS = 20 * 3_600_000;

interface Tokens {
  refresh: string;
  access: string;
  expiresAt: number;
}

interface GoogleEvent {
  id: string;
  status?: string;
  summary?: string;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  extendedProperties?: { private?: Record<string, string> };
}

function config() {
  const found = serverConfig.googleCalendar();
  if (!found) throw new HttpError(404, "Google Calendar isn't set up on this server yet.");
  return found;
}

const cipherKey = () => createHash("sha256").update(config().key).digest();

function seal(tokens: Tokens): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cipherKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(tokens), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

function open(secret: string): Tokens {
  const raw = Buffer.from(secret, "base64");
  const decipher = createDecipheriv("aes-256-gcm", cipherKey(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8")) as Tokens;
}

/** The address to send the user to. The state ties Google's answer to this account. */
export async function startGoogleConnect(userId: string, origin: string): Promise<string> {
  const { clientId } = config();
  const state = randomBytes(24).toString("base64url");
  await sql("insert into oauth_states (state_hash, user_id, provider, expires_at) values ($1, $2, 'google', now() + make_interval(mins => $3::int))", [
    sha256(state),
    userId,
    STATE_MINUTES,
  ]);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${origin}/api/connect/google/callback`,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

async function tokenRequest(body: Record<string, string>) {
  const { clientId, clientSecret } = config();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...body }).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };
  return { ok: res.ok && Boolean(json.access_token), json };
}

/** Only the account that started connecting can finish it, so nobody can attach their calendar to someone else. */
export async function finishGoogleConnect(userId: string, origin: string, state: string, code: string): Promise<void> {
  const [row] = await sql<{ user_id: string }>("delete from oauth_states where state_hash = $1 and user_id = $2 and provider = 'google' and expires_at > now() returning user_id", [
    sha256(state),
    userId,
  ]);
  if (!row) throw new HttpError(400, "That link expired. Connect Google Calendar again.");
  const { ok, json } = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: `${origin}/api/connect/google/callback` });
  if (!ok || !json.refresh_token) throw new HttpError(502, "Google didn't finish connecting. Try again.");
  const granted = (json.scope ?? "").split(" ");
  if (!SCOPES.every((s) => granted.includes(s))) throw new HttpError(400, "Tick both boxes on Google's page so FollowThru can plan around your meetings.");
  const secret = seal({ refresh: json.refresh_token, access: json.access_token!, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 });
  await sql(
    `insert into connections (user_id, provider, secret) values ($1, 'google', $2)
     on conflict (user_id, provider) do update set secret = $2, status = 'ok', synced_at = null, sync_started_at = null`,
    [userId, secret],
  );
}

export async function disconnectGoogle(userId: string): Promise<void> {
  const [row] = await sql<{ secret: string }>("delete from connections where user_id = $1 and provider = 'google' returning secret", [userId]);
  await sql("update todos set gcal_start = null where user_id = $1", [userId]);
  if (!row) return;
  try {
    await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: open(row.secret).refresh }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // The tokens are gone from our side either way.
  }
}

export async function calendarConnection(userId: string): Promise<CalendarConnectionView> {
  const [row] = await sql<{ status: string; synced_at: unknown }>("select status, synced_at from connections where user_id = $1 and provider = 'google'", [userId]);
  return {
    available: serverConfig.googleCalendar() !== null,
    status: !row ? "off" : row.status === "ok" ? "ok" : "reconnect",
    syncedAt: iso(row?.synced_at),
  };
}

class GoogleError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

class NeedsReconnect extends Error {}

async function accessToken(userId: string, secret: string): Promise<string> {
  const tokens = open(secret);
  if (tokens.expiresAt - Date.now() > 60_000) return tokens.access;
  const { ok, json } = await tokenRequest({ grant_type: "refresh_token", refresh_token: tokens.refresh });
  if (json.error === "invalid_grant") throw new NeedsReconnect("Google access was removed");
  if (!ok) throw new GoogleError(502, "Google didn't refresh the connection");
  const next = { ...tokens, access: json.access_token!, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
  await sql("update connections set secret = $2 where user_id = $1 and provider = 'google'", [userId, seal(next)]);
  return next.access;
}

async function google<T>(token: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401) throw new NeedsReconnect("Google turned the connection down");
  if (!res.ok) throw new GoogleError(res.status, `Google Calendar responded ${res.status} to ${method}`);
  return (res.status === 204 ? null : await res.json()) as T;
}

/** Event ids may only use 0-9 and a-v, so a to-do's event is always findable from its own id. */
const eventId = (todoId: string) => `ft${sha256(todoId).slice(0, 40)}`;

async function listEvents(token: string, calendarId: string, now: Date): Promise<GoogleEvent[]> {
  const events: GoogleEvent[] = [];
  let page: string | undefined;
  do {
    const params = new URLSearchParams({
      timeMin: new Date(now.getTime() - LOOK_BACK_MS).toISOString(),
      singleEvents: "true",
      showDeleted: "true",
      maxResults: "2500",
      ...(page ? { pageToken: page } : {}),
    });
    const res = await google<{ items?: GoogleEvent[]; nextPageToken?: string }>(token, "GET", `/calendars/${encodeURIComponent(calendarId)}/events?${params}`);
    events.push(...(res.items ?? []));
    page = res.nextPageToken;
  } while (page);
  return events;
}

function eventBody(t: TodoRow, zone: string) {
  const start = Date.parse(iso(t.scheduled_at)!);
  return {
    summary: `${t.status === "done" ? "✓ " : ""}${t.title}`,
    status: "confirmed",
    start: { dateTime: new Date(start).toISOString(), timeZone: zone },
    end: { dateTime: new Date(start + t.duration_minutes * 60_000).toISOString(), timeZone: zone },
    // FollowThru sends its own reminders.
    reminders: { useDefault: false },
    extendedProperties: { private: { followthru: "1" } },
  };
}

const time = (value: { dateTime?: string } | undefined) => (value?.dateTime ? Date.parse(value.dateTime) : NaN);
const loadTodos = (userId: string, now: Date) =>
  sql<TodoRow & { gcal_start: unknown }>("select * from todos where user_id = $1 and (status = 'open' or done_at >= $2) order by scheduled_at", [
    userId,
    new Date(now.getTime() - LOOK_BACK_MS),
  ]);

async function sync(user: Person, row: { secret: string; calendar_id: string | null }, now: Date) {
  const token = await accessToken(user.id, row.secret);
  let calendarId = row.calendar_id;
  let events: GoogleEvent[] = [];
  if (calendarId) {
    try {
      events = await listEvents(token, calendarId, now);
    } catch (error) {
      if (!(error instanceof GoogleError) || (error.status !== 404 && error.status !== 410)) throw error;
      calendarId = null; // the whole calendar was deleted in Google: make a new one, keep the to-dos
    }
  }
  if (!calendarId) {
    calendarId = (await google<{ id: string }>(token, "POST", "/calendars", { summary: "FollowThru", timeZone: user.timezone })).id;
    await sql("update connections set calendar_id = $2 where user_id = $1 and provider = 'google'", [user.id, calendarId]);
    await sql("update todos set gcal_start = null where user_id = $1", [user.id]);
  }
  const byId = new Map(events.map((e) => [e.id, e]));

  // 1. What was changed in Google wins: a drag moves the to-do, a delete removes it.
  for (const t of await loadTodos(user.id, now)) {
    const event = byId.get(eventId(t.id));
    const last = t.gcal_start ? Date.parse(iso(t.gcal_start)!) : null;
    if (!event || last === null || t.status !== "open") continue;
    if (event.status === "cancelled") {
      await deleteTodo(user, t.id);
      continue;
    }
    const start = time(event.start);
    const minutes = Math.round((time(event.end) - start) / 60_000);
    if (Number.isNaN(start) || start === last) continue;
    const at = DateTime.fromMillis(start, { zone: user.timezone });
    try {
      await updateTodo(user, t.id, {
        date: at.toISODate()!,
        startMinutes: at.hour * 60 + at.minute,
        ...(minutes >= 5 && minutes <= 480 ? { durationMinutes: minutes } : {}),
      }, now);
      await sql("update todos set gcal_start = $2 where id = $1", [t.id, new Date(start)]);
    } catch (error) {
      if (!(error instanceof HttpError)) throw error; // dragged into the past: put it back below
    }
  }

  // 2. Meetings are off limits, and whatever sat on top of a new one moves.
  const until = new Date(now.getTime() + LOOK_AHEAD_MS);
  const free = await google<{ calendars?: Record<string, { busy?: { start: string; end: string }[] }> }>(token, "POST", "/freeBusy", {
    timeMin: now.toISOString(),
    timeMax: until.toISOString(),
    items: [{ id: "primary" }],
  });
  const own = events.filter((e) => e.status !== "cancelled" && !e.extendedProperties?.private?.followthru && !Number.isNaN(time(e.start)));
  const busy: Interval[] = [
    ...Object.values(free.calendars ?? {}).flatMap((c) => c.busy ?? []).map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) })),
    ...own.map((e) => ({ start: time(e.start), end: time(e.end) })),
  ].filter((b) => b.end > b.start && b.end - b.start < WHOLE_DAY_MS);
  await sql("update connections set busy = $2 where user_id = $1 and provider = 'google'", [user.id, JSON.stringify(busy)]);
  await makeWay(user, busy, now);

  // 3. Everything else goes from FollowThru to Google.
  const base = `/calendars/${encodeURIComponent(calendarId)}/events`;
  const mine = new Set<string>();
  for (const t of await loadTodos(user.id, now)) {
    const id = eventId(t.id);
    mine.add(id);
    const event = byId.get(id);
    const body = eventBody(t, user.timezone);
    const gone = !event || event.status === "cancelled";
    if (gone && t.status === "done") continue;
    const same = !gone && event.summary === body.summary && time(event.start) === Date.parse(body.start.dateTime) && time(event.end) === Date.parse(body.end.dateTime);
    if (!same) {
      if (event) await google(token, "PATCH", `${base}/${id}`, body);
      else {
        try {
          await google(token, "POST", base, { id, ...body });
        } catch (error) {
          if (!(error instanceof GoogleError) || error.status !== 409) throw error;
          await google(token, "PATCH", `${base}/${id}`, body);
        }
      }
    }
    await sql("update todos set gcal_start = $2 where id = $1 and scheduled_at = $2", [t.id, new Date(Date.parse(body.start.dateTime))]);
  }
  for (const e of events) {
    if (e.status === "cancelled" || mine.has(e.id) || !e.extendedProperties?.private?.followthru) continue;
    try {
      await google(token, "DELETE", `${base}/${e.id}`);
    } catch (error) {
      if (!(error instanceof GoogleError) || (error.status !== 404 && error.status !== 410)) throw error;
    }
  }
}

/** Two-way sync, at most every few minutes, or within seconds of a change in the plan. */
export async function syncCalendarIfDue(user: Person, now = new Date()): Promise<boolean> {
  if (!serverConfig.googleCalendar()) return false;
  const [row] = await sql<{ secret: string; calendar_id: string | null }>(
    `update connections c set sync_started_at = $2::timestamptz
      where c.user_id = $1 and c.provider = 'google' and c.status = 'ok'
        and (c.sync_started_at is null or c.sync_started_at < $2::timestamptz - interval '2 minutes')
        and (c.synced_at is null or c.synced_at < $3::timestamptz
             or (c.synced_at < $4::timestamptz and exists (
                  select 1 from todos t where t.user_id = c.user_id and t.status = 'open' and t.gcal_start is distinct from t.scheduled_at)))
      returning secret, calendar_id`,
    [user.id, now, new Date(now.getTime() - FRESH_MS), new Date(now.getTime() - CHANGED_MS)],
  );
  if (!row) return false;
  try {
    await sync(user, row, now);
    await sql("update connections set synced_at = $2, sync_started_at = null where user_id = $1 and provider = 'google'", [user.id, now]);
    return true;
  } catch (error) {
    // Left claimed after a hiccup, so the next try waits two minutes instead of hammering Google.
    if (error instanceof NeedsReconnect) await sql("update connections set status = 'reconnect' where user_id = $1 and provider = 'google'", [user.id]);
    console.error(`[calendar] sync failed: ${error instanceof Error ? error.message : "unknown"}`);
    return false;
  }
}
