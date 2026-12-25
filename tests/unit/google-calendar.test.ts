import { DateTime } from "luxon";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDemoUser } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";
import { calendarConnection, finishGoogleConnect, startGoogleConnect, syncCalendarIfDue } from "@/lib/server/google-calendar";
import { createTodo, createTodoSchema, listTodos, updateTodo } from "@/lib/server/todos";

const zone = "America/Los_Angeles";
const day = DateTime.now().setZone(zone).plus({ days: 1 }).toISODate()!;
const at = (time: string) => DateTime.fromISO(`${day}T${time}`, { zone }).toJSDate();
const SCOPES = "https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.freebusy";

type Event = { id: string; status: string; summary: string; start: { dateTime: string }; end: { dateTime: string }; extendedProperties?: unknown };

/** Just enough of Google to sync against. */
function fakeGoogle() {
  const events = new Map<string, Event>();
  const google = { events, busy: [] as { start: string; end: string }[], refresh: "ok" as "ok" | "invalid_grant", calls: [] as string[], scope: SCOPES };
  const json = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status });
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const method = init.method ?? "GET";
    google.calls.push(`${method} ${url.pathname}`);
    if (url.hostname === "oauth2.googleapis.com") {
      if (google.refresh !== "ok") return json({ error: google.refresh }, 400);
      return json({ access_token: "access", refresh_token: "refresh", expires_in: 3600, scope: google.scope });
    }
    const body = init.body ? JSON.parse(String(init.body)) : null;
    const id = url.pathname.split("/events/")[1];
    if (url.pathname.endsWith("/calendars")) return json({ id: "cal@group" });
    if (url.pathname.endsWith("/freeBusy")) return json({ calendars: { primary: { busy: google.busy } } });
    if (method === "GET") return json({ items: [...events.values()] });
    if (method === "POST") {
      if (events.has(body.id)) return json({}, 409);
      events.set(body.id, body);
      return json(body);
    }
    if (method === "PATCH") {
      events.set(id, { ...events.get(id)!, ...body });
      return json(events.get(id));
    }
    events.get(id)!.status = "cancelled";
    return json(null, 204);
  });
  return google;
}

const connect = async (user: { id: string }) => {
  const url = new URL(await startGoogleConnect(user.id, "https://app.example"));
  await finishGoogleConnect(user.id, "https://app.example", url.searchParams.get("state")!, "code");
};
const add = (user: { id: string; timezone: string }, input: Record<string, unknown>) => createTodo(user, createTodoSchema.parse(input), at("07:50"));

describe("google calendar", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_CLIENT_ID", "id");
    vi.stubEnv("GOOGLE_CALENDAR_CLIENT_SECRET", "secret");
    vi.stubEnv("CONNECTIONS_KEY", "a test key");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("only lets the account that started connecting finish, once, with both permissions", async () => {
    const google = fakeGoogle();
    const [mine, other] = [await createDemoUser(zone), await createDemoUser(zone)];
    const state = new URL(await startGoogleConnect(mine.id, "https://app.example")).searchParams.get("state")!;
    await expect(finishGoogleConnect(other.id, "https://app.example", state, "code")).rejects.toThrow("expired");
    await finishGoogleConnect(mine.id, "https://app.example", state, "code");
    await expect(finishGoogleConnect(mine.id, "https://app.example", state, "code")).rejects.toThrow("expired");
    const [row] = await sql<{ secret: string }>("select secret from connections where user_id = $1", [mine.id]);
    expect(row.secret).not.toContain("refresh");
    expect(Buffer.from(row.secret, "base64").toString()).not.toContain("refresh");
    google.scope = SCOPES.split(" ")[0];
    await expect(connect(other)).rejects.toThrow("Tick both");
  });

  it("puts the plan in Google, follows changes both ways and works around meetings", async () => {
    const google = fakeGoogle();
    const user = await createDemoUser(zone);
    await connect(user);
    const { todo: write } = await add(user, { title: "Write", durationMinutes: 60 });
    const { todo: swim } = await add(user, { title: "Swim", durationMinutes: 60 });
    google.busy = [{ start: at("08:30").toISOString(), end: at("10:00").toISOString() }];
    expect(await syncCalendarIfDue(user, at("07:55"))).toBe(true);

    const titled = (title: string) => [...google.events.values()].find((e) => e.summary.endsWith(title))!;
    const now = await listTodos(user, at("07:55"));
    expect(now.find((t) => t.id === write.id)!.scheduledAt).toBe(at("10:00").toISOString());
    expect(titled("Write").start.dateTime).toBe(at("10:00").toISOString());
    expect(titled("Swim").start.dateTime).toBe(now.find((t) => t.id === swim.id)!.scheduledAt);
    expect(JSON.stringify(now)).not.toContain(at("08:30").toISOString());

    // Nothing changed, so nothing is asked of Google until it is due again.
    expect(await syncCalendarIfDue(user, at("07:56"))).toBe(false);

    // Drag one in Google, delete the other.
    Object.assign(titled("Write"), { start: { dateTime: at("15:00").toISOString() }, end: { dateTime: at("16:30").toISOString() } });
    titled("Swim").status = "cancelled";
    google.calls.length = 0;
    expect(await syncCalendarIfDue(user, at("08:04"))).toBe(true);
    const after = await listTodos(user, at("08:04"));
    expect(after.map((t) => [t.title, t.scheduledAt, t.durationMinutes])).toEqual([["Write", at("15:00").toISOString(), 90]]);
    expect(google.calls.filter((c) => /^(POST .*events|PATCH|DELETE)/.test(c))).toEqual([]);

    // Finish it in FollowThru.
    await updateTodo(user, write.id, { done: true }, at("15:30"));
    expect(await syncCalendarIfDue(user, at("15:31"))).toBe(true);
    expect(titled("Write").summary).toBe("✓ Write");
  });

  it("asks to connect again when Google takes the access away", async () => {
    const google = fakeGoogle();
    const user = await createDemoUser(zone);
    await connect(user);
    google.refresh = "invalid_grant";
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    expect(await syncCalendarIfDue(user, new Date())).toBe(false);
    vi.useRealTimers();
    expect((await calendarConnection(user.id)).status).toBe("reconnect");
  });
});
