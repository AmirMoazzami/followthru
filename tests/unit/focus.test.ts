import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { likelyAt, nameInPublic, saidDistractions, tidyDistraction } from "@/lib/distractions";
import { createDemoUser } from "@/lib/server/auth";
import { checkIns } from "@/lib/server/check-ins";
import { giveFeedback, handleCoachMessage } from "@/lib/server/coach-chat";
import { lookAfter } from "@/lib/server/day";
import { sql } from "@/lib/server/db";
import { addNoGo, deleteNoGo, finishFocus, focusView, logSlip, noGoList, slipSchema, startFocus, startFocusSchema, undoSlips, updateNoGo, updateSlip } from "@/lib/server/focus";
import { talk, talkSchema, undoTalk } from "@/lib/server/talk";
import { createTodo, createTodoSchema, listTodos } from "@/lib/server/todos";

const zone = "America/Los_Angeles";
const day = DateTime.now().setZone(zone).plus({ days: 1 }).toISODate()!;
const at = (time: string, plusDays = 0) => DateTime.fromISO(`${day}T${time}`, { zone }).plus({ days: plusDays }).toJSDate();
type User = Awaited<ReturnType<typeof createDemoUser>>;
const slip = (user: User, now: Date, what: string, minutes = 0) => logSlip(user, slipSchema.parse({ what, minutes }), now);
const labels = async (user: User, now: Date) => (await noGoList(user, now)).map((n) => n.label);

describe("naming what got you", () => {
  it("counts different names for one thing together", () => {
    expect(["insta", " my phone.", "the news", "INSTAGRAM", "my thoughts", "my sister calling"].map(tidyDistraction)).toEqual([
      "Instagram", "Phone", "News", "Instagram", "My thoughts", "My sister calling",
    ]);
  });

  it("hears it in what someone says, and leaves work out of it", () => {
    expect(saidDistractions("I got distracted by insta again and lost an hour on YouTube today.")).toEqual([
      { by: "Instagram", minutes: null }, { by: "YouTube", minutes: 60 },
    ]);
    expect(saidDistractions("Spent 20 minutes scrolling TikTok")).toEqual([{ by: "TikTok", minutes: 20 }]);
    expect(saidDistractions("Wasted half an hour on games, then half an hour on games")).toEqual([{ by: "Games", minutes: 30 }]);
    expect(saidDistractions("I spent 2 hours on the report. The dentist is at 3.")).toEqual([]);
  });

  it("only names everyday things on a lock screen", () => {
    expect([nameInPublic("Instagram"), nameInPublic("My sister calling")]).toEqual([true, false]);
  });
});

describe("focus time", () => {
  it("adds up a block, puts what got in the way on the no-go list and says so", async () => {
    const user = await createDemoUser(zone);
    const { session } = await startFocus(user, { title: "Study biology", minutes: 45 }, at("14:00"));
    expect(session).toMatchObject({ title: "Study biology", plannedMinutes: 45, endsAt: at("14:45").toISOString(), slips: [] });
    const first = await slip(user, at("14:10"), "insta");
    await updateSlip(user.id, first.id, { minutes: 10 });
    await slip(user, at("14:30"), "Instagram");
    await slip(user, at("14:35"), "Snacks", 2);
    const result = await finishFocus(user, { id: session!.id, done: false }, at("14:50"));
    expect(result).toMatchObject({ minutes: 38, lost: 12, slips: 3 });
    expect(result.feedback).toContain("38 of 50 minutes on Study biology. Instagram got you. That's 2 times in 30 days.");
    await expect(finishFocus(user, { id: session!.id, done: false }, at("14:51"))).rejects.toThrow("already ended");

    const view = await focusView(user, at("15:00"));
    expect(view.session).toBeNull();
    expect(view.week).toEqual({ sessions: 1, minutes: 38, lost: 12 });
    expect(view.noGo.map((n) => [n.label, n.times, n.minutesLost])).toEqual([["Instagram", 2, 10], ["Snacks", 1, 2]]);
  });

  it("praises a clean block and never runs two at once", async () => {
    const user = await createDemoUser(zone);
    await startFocus(user, { title: "One", minutes: 25 }, at("09:00"));
    const { session } = await startFocus(user, { title: "", minutes: 25 }, at("09:10"));
    expect(session!.title).toBe("Focus time");
    expect(await sql("select 1 from focus_sessions where user_id = $1 and ended_at is null", [user.id])).toHaveLength(1);
    expect((await finishFocus(user, { id: session!.id, done: false }, at("09:35"))).feedback).toContain("nothing pulled you away");
  });

  it("starts its to-do, gives it room and marks it done", async () => {
    const user = await createDemoUser(zone);
    const add = (title: string) => createTodo(user, createTodoSchema.parse({ title, durationMinutes: 30 }), at("10:00"));
    const { todo } = await add("Essay");
    await add("Laundry");
    const { session } = await startFocus(user, { title: "", minutes: 60, todoId: todo.id }, at("10:00"));
    expect(session).toMatchObject({ title: "Essay", todoId: todo.id });
    const open = async () => Object.fromEntries((await listTodos(user, at("10:01"))).filter((t) => t.status === "open").map((t) => [t.title, t]));
    const { Essay, Laundry } = await open();
    expect(Essay).toMatchObject({ durationMinutes: 60, startedAt: at("10:00").toISOString() });
    expect(Date.parse(Laundry.scheduledAt)).toBeGreaterThanOrEqual(at("11:00").getTime());
    // The to-do already asks at 11:00, so the block doesn't ask too.
    expect((await checkIns(user, at("10:01"))).filter((c) => c.kind === "focus")).toEqual([]);
    await finishFocus(user, { id: session!.id, done: true }, at("10:50"));
    expect((await open()).Essay).toBeUndefined();
  });

  it("says when time is up, and closes a block nobody ended", async () => {
    const user = await createDemoUser(zone);
    await startFocus(user, { title: "Read", minutes: 30 }, at("09:00"));
    const [up] = (await checkIns(user, at("09:05"))).filter((c) => c.kind === "focus");
    expect(up).toMatchObject({ title: "Time's up: Read", at: at("09:30").toISOString(), path: "/focus", actions: [] });
    expect((await focusView(user, at("10:20"))).session).not.toBeNull();
    const later = await focusView(user, at("10:31"));
    expect([later.session, later.week.minutes]).toEqual([null, 30]);
  });
});

describe("the no-go list", () => {
  it("can be planned for, added to, undone and cleared", async () => {
    const user = await createDemoUser(zone);
    await addNoGo(user, { what: "Phone", instead: "Leave it in the kitchen" }, at("08:00"));
    const { id } = await slip(user, at("09:00"), "Games");
    expect(await labels(user, at("09:01"))).toEqual(["Games", "Phone"]);
    await undoSlips(user.id, [id]);
    expect(await labels(user, at("09:02"))).toEqual(["Phone"]);
    const logged = await slip(user, at("09:03"), "phone");
    await undoSlips(user.id, [logged.id]);
    const [phone] = await noGoList(user, at("09:04"));
    expect(phone).toMatchObject({ label: "Phone", instead: "Leave it in the kitchen", times: 0, active: true });
    await updateNoGo(user.id, phone.id, { instead: "Switch it off" });
    expect((await noGoList(user, at("09:05")))[0].instead).toBe("Switch it off");
    const other = await createDemoUser(zone);
    await expect(updateNoGo(other.id, phone.id, { instead: "x" })).rejects.toThrow();
    await expect(deleteNoGo(other.id, phone.id)).rejects.toThrow();
    await deleteNoGo(user.id, phone.id);
    expect(await labels(user, at("09:06"))).toEqual([]);
  });

  it("learns when each thing strikes, warns about that one first, and lets old ones rest", async () => {
    const user = await createDemoUser(zone);
    for (const d of [0, 1, 2]) {
      await slip(user, at("14:20", d), "YouTube", 5);
      await slip(user, at("20:10", d), "Phone", 30);
    }
    const list = await noGoList(user, at("21:00", 2));
    expect(list.map((n) => [n.label, n.usually])).toEqual([["Phone", "between 8 PM and 9 PM"], ["YouTube", "between 2 PM and 3 PM"]]);
    expect([14, 20].map((h) => likelyAt(list, h)[0].label)).toEqual(["YouTube", "Phone"]);
    await createTodo(user, createTodoSchema.parse({ title: "Study", durationMinutes: 60, startMinutes: 14 * 60, date: DateTime.fromISO(day).plus({ days: 3 }).toISODate()! }), at("08:00", 3));
    const start = (await checkIns(user, at("13:00", 3))).find((c) => c.kind === "start");
    expect(start?.body).toContain("Watch out for YouTube.");
    expect((await noGoList(user, at("09:00", 40))).map((n) => n.active)).toEqual([false, false]);
  });

  it("warns once each morning, before anything happens, and keeps private things off the lock screen", async () => {
    const user = await createDemoUser(zone);
    await slip(user, at("14:00"), "Instagram", 20);
    await slip(user, at("15:00"), "My sister calling", 5);
    expect((await lookAfter(user, at("16:00"))).warned).toBe(false);
    expect((await lookAfter(user, at("03:00", 1))).warned).toBe(false);
    expect((await lookAfter(user, at("09:00", 1))).warned).toBe(true);
    expect((await lookAfter(user, at("09:01", 1))).warned).toBe(false);
    const [note] = await sql<{ title: string; body: string }>("select title, body from notifications where user_id = $1 and kind = 'coach_warning'", [user.id]);
    expect(note.body).toContain("Instagram");
    expect(note.body).not.toContain("sister");
    const [message] = await sql<{ content: string }>("select content from coach_messages where user_id = $1 and kind = 'warning'", [user.id]);
    expect(message.content).toContain("- Instagram: 1 time in 30 days, 20 min lost");
    expect(message.content).toContain("My sister calling");
    expect((await lookAfter(user, at("09:00", 2))).warned).toBe(true);
    const clean = await createDemoUser(zone);
    expect((await lookAfter(clean, at("09:00", 1))).warned).toBe(false);
  });
});

describe("telling the app or the coach, without any AI", () => {
  it("puts what was said on the list, and takes it back on undo", async () => {
    const user = await createDemoUser(zone);
    const result = await talk(user, talkSchema.parse({ text: "I got distracted by TikTok" }), at("10:00"));
    expect(result.changes).toEqual(["On your no-go list: TikTok"]);
    expect(await labels(user, at("10:01"))).toEqual(["TikTok"]);
    await undoTalk(user.id, result.undoId!, at("10:02"));
    expect(await labels(user, at("10:03"))).toEqual([]);
  });

  it("doesn't take the time you mention something for the time it happened, except during a focus block", async () => {
    const user = await createDemoUser(zone);
    for (const d of [0, 1, 2]) await talk(user, talkSchema.parse({ text: "I lost an hour on YouTube after lunch", mode: "evening" }), at("21:00", d));
    const [youtube] = await noGoList(user, at("21:30", 2));
    expect(youtube).toMatchObject({ label: "YouTube", times: 3, minutesLost: 180, usually: null });
    const busy = await createDemoUser(zone);
    for (const d of [0, 1, 2]) {
      await startFocus(busy, startFocusSchema.parse({ title: "Study", minutes: 25 }), at("14:00", d));
      await handleCoachMessage(busy, "I got distracted by TikTok", false, at("14:10", d));
    }
    expect((await noGoList(busy, at("15:00", 2)))[0].usually).toBe("between 2 PM and 3 PM");
  });

  it("answers what the don'ts are and brings them up in the evening", async () => {
    const user = await createDemoUser(zone);
    expect((await handleCoachMessage(user, "What are my don'ts?", false, at("09:00"))).reply.content).toContain("Nothing is on your no-go list yet");
    const slipped = (await handleCoachMessage(user, "I got sidetracked by YouTube", false, at("10:00"))).reply.content;
    expect(slipped).toContain("YouTube: noted on your no-go list.");
    expect(slipped).toContain("25 minute focus block");
    expect(slipped).not.toMatch(/deposit/i);
    expect((await handleCoachMessage(user, "What are my don'ts?", false, at("11:00"))).reply.content).toContain("- YouTube: 1 time in 30 days");
    expect((await giveFeedback(user, at("21:00"))).content).toContain("Pulled you away: YouTube");
  });
});
