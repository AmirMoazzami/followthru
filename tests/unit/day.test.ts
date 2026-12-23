import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { createDemoUser } from "@/lib/server/auth";
import { giveFeedback, handleCoachMessage } from "@/lib/server/coach-chat";
import { lookAfter } from "@/lib/server/day";
import { updateDaySettings } from "@/lib/server/day-settings";
import { sql } from "@/lib/server/db";
import { listJournal } from "@/lib/server/journal";
import { listMemories, remember } from "@/lib/server/memories";
import { talk, talkSchema, undoTalk } from "@/lib/server/talk";
import { answerTodo, catchUp, createTodo, createTodoSchema, listTodos, startDay, updateTodo } from "@/lib/server/todos";

const zone = "America/Los_Angeles";
const day = DateTime.now().setZone(zone).plus({ days: 1 }).toISODate()!;
const at = (time: string, plusDays = 0) => DateTime.fromISO(`${day}T${time}`, { zone }).plus({ days: plusDays }).toJSDate();
const clock = (iso: string) => {
  const t = DateTime.fromISO(iso, { zone });
  const days = Math.round(t.startOf("day").diff(DateTime.fromISO(day, { zone }), "days").days);
  return `${days ? `+${days} ` : ""}${t.toFormat("HH:mm")}`;
};
type User = Awaited<ReturnType<typeof createDemoUser>>;
const add = (user: User, now: Date, input: Record<string, unknown>) => createTodo(user, createTodoSchema.parse(input), now);
const plan = async (user: User, now: Date) =>
  Object.fromEntries((await listTodos(user, now)).filter((t) => t.status === "open").map((t) => [t.title, clock(t.scheduledAt)]));
const say = (user: User, now: Date, text: string, mode: "now" | "evening" = "now") => talk(user, talkSchema.parse({ text, mode }), now);
const notes = (user: User, kind: string) => sql("select * from notifications where user_id = $1 and kind = $2", [user.id, kind]);

describe("keeping the day on track", () => {
  it("rebuilds the day by priority once something is missed, and leaves set times alone", async () => {
    const user = await createDemoUser(zone);
    await add(user, at("09:00"), { title: "Low", priority: 3, durationMinutes: 60 });
    await add(user, at("09:00"), { title: "Mid", priority: 2, durationMinutes: 60 });
    await add(user, at("09:00"), { title: "Dentist", durationMinutes: 60, startMinutes: 11 * 60, fixed: true });
    await add(user, at("09:00"), { title: "High", priority: 1, durationMinutes: 60, startMinutes: 14 * 60 });
    expect(await plan(user, at("09:00"))).toEqual({ Low: "09:00", Mid: "10:00", Dentist: "11:00", High: "14:00" });

    expect(await catchUp(user, at("10:10"))).toBeNull();
    const result = await catchUp(user, at("10:16"));
    expect(result?.missed).toEqual(["Low"]);
    // Mid is under way so it keeps its box, the 2 PM the user chose holds, Low takes the next gap.
    expect(await plan(user, at("10:16"))).toEqual({ Low: "12:00", Mid: "10:00", Dentist: "11:00", High: "14:00" });
    expect(await catchUp(user, at("10:17"))).toBeNull();
    expect(await notes(user, "day_rebuilt")).toHaveLength(1);
  });

  it("does nothing at night or when it is switched off", async () => {
    const user = await createDemoUser(zone);
    await add(user, at("21:00"), { title: "Read", durationMinutes: 30 });
    expect(await catchUp(user, at("23:30"))).toBeNull();
    await updateDaySettings(user.id, { autoReplan: false });
    expect(await catchUp(user, at("10:00", 1))).toBeNull();
    await updateDaySettings(user.id, { autoReplan: true });
    expect((await catchUp(user, at("10:00", 1)))?.missed).toEqual(["Read"]);
  });

  it("gives 15 more minutes and shifts what follows", async () => {
    const user = await createDemoUser(zone);
    const { todo } = await add(user, at("09:00"), { title: "Write", durationMinutes: 60 });
    await add(user, at("09:00"), { title: "Next", durationMinutes: 30 });
    const { todos } = await answerTodo(user, todo.id, "more", at("09:58"));
    expect(todos.find((t) => t.title === "Write")?.durationMinutes).toBe(75);
    expect(await plan(user, at("09:58"))).toEqual({ Write: "09:00", Next: "10:15" });
    await answerTodo(user, todo.id, "done", at("10:10"));
    expect(await plan(user, at("10:10"))).toEqual({ Next: "10:15" });
  });

  it("starts the day early with yesterday's leftovers, most important first", async () => {
    const user = await createDemoUser(zone);
    await add(user, at("20:00", -1), { title: "Left over", priority: 1, durationMinutes: 30 });
    await add(user, at("20:00", -1), { title: "Small", priority: 3, durationMinutes: 30, date: day });
    const started = await startDay(user, at("06:10"));
    expect(started.carried).toBe(1);
    expect(started.today.map((t) => `${clock(t.scheduledAt)} ${t.title}`)).toEqual(["06:10 Left over", "06:40 Small"]);
    // Starting twice, from the phone and the watch, changes nothing.
    const again = await startDay(user, at("07:30"));
    expect(again.startedAt).toBe(started.startedAt);
    expect(await plan(user, at("07:30"))).toEqual({ "Left over": "06:10", Small: "06:40" });
  });

  it("makes room when something flexible sits on a new set time", async () => {
    const user = await createDemoUser(zone);
    const { todo } = await add(user, at("09:00"), { title: "Flexible", durationMinutes: 60 });
    await add(user, at("09:00"), { title: "Call", durationMinutes: 30, startMinutes: 9 * 60 + 30 });
    expect(await plan(user, at("09:00"))).toEqual({ Flexible: "10:00", Call: "09:30" });
    await updateTodo(user, todo.id, { date: day, startMinutes: 9 * 60 + 30 }, at("09:00"));
    // Both times were chosen by hand, so both stay and only what is flexible gives way.
    await add(user, at("09:00"), { title: "Bumped", durationMinutes: 30, date: day });
    expect(await plan(user, at("09:00"))).toEqual({ Flexible: "09:30", Call: "09:30", Bumped: "09:00" });
    await add(user, at("09:00"), { title: "Urgent call", durationMinutes: 15, startMinutes: 9 * 60 + 10 });
    expect(await plan(user, at("09:00"))).toEqual({ Flexible: "09:30", Call: "09:30", "Urgent call": "09:10", Bumped: "10:30" });
  });
});

describe("talking to the app without any AI", () => {
  it("journals at night, plans tomorrow and leaves the story out of the plan", async () => {
    const user = await createDemoUser(zone);
    const now = at("21:30", -1);
    const res = await say(user, now, "Today was hard and I skipped lunch. Tomorrow I need to call the bank at 10am, finish the report for 90 min urgent and buy milk. My back hurts.", "evening");
    expect(await plan(user, now)).toEqual({ "Call the bank": "10:00", "Finish the report": "08:00", "Buy milk": "09:30" });
    expect(res.changes).toHaveLength(4);
    expect((await listMemories(user.id)).map((m) => [m.kind, m.body])).toEqual([["struggle", "My back hurts."]]);
    expect((await listJournal(user.id))[0].body).toContain("skipped lunch");
  });

  it("changes the plan, remembers things and puts it all back on undo", async () => {
    const user = await createDemoUser(zone);
    const now = at("09:00");
    await add(user, now, { title: "Gym session", durationMinutes: 60 });
    await add(user, now, { title: "Weekly report", durationMinutes: 60 });
    const before = await listTodos(user, now);
    const res = await say(user, now, "Move the gym session to 6pm. I finished the weekly report. Remember that the garage code is 4412. Buy milk tomorrow.");
    expect(await plan(user, now)).toEqual({ "Gym session": "18:00", "Buy milk": "+1 08:00" });
    expect((await listMemories(user.id)).map((m) => m.body)).toEqual(["The garage code is 4412"]);
    expect(res.changes).toHaveLength(4);
    await undoTalk(user.id, res.undoId!, at("09:05"));
    expect(await listTodos(user, now)).toEqual(before);
    expect(await listMemories(user.id)).toEqual([]);
    await expect(undoTalk(user.id, res.undoId!, at("09:05"))).rejects.toThrow("too late");
  });

  it("treats tomorrow as the coming morning after midnight", async () => {
    const user = await createDemoUser(zone);
    await say(user, at("00:40"), "Tomorrow I need to pay rent", "evening");
    expect(await plan(user, at("00:40"))).toEqual({ "Pay rent": "08:00" });
  });
});

describe("the coach remembers", () => {
  it("keeps a struggle, checks back once a day and backs off", async () => {
    const user = await createDemoUser(zone);
    await handleCoachMessage(user, "I had a long day. I keep scrolling in bed until 2.", false, at("12:00"));
    expect((await listMemories(user.id)).map((m) => [m.kind, m.body])).toEqual([["struggle", "I keep scrolling in bed until 2."]]);

    expect((await lookAfter(user, at("08:30", 1))).checkedIn).toBe(false);
    expect((await lookAfter(user, at("11:30", 1))).checkedIn).toBe(true);
    expect((await lookAfter(user, at("11:31", 1))).checkedIn).toBe(false);
    expect((await lookAfter(user, at("11:30", 2))).checkedIn).toBe(false);
    expect((await lookAfter(user, at("11:30", 3))).checkedIn).toBe(true);
    const sent = await notes(user, "coach_followup");
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent)).not.toContain("scrolling");
  });

  it("never turns a crisis into a reminder", async () => {
    const user = await createDemoUser(zone);
    const { reply } = await handleCoachMessage(user, "I'm so stressed I want to kill myself", false, at("12:00"));
    expect(reply.content).toContain("988");
    expect(await listMemories(user.id)).toEqual([]);
  });

  it("gives feedback every evening once, and whenever asked", async () => {
    const user = await createDemoUser(zone);
    const { todo } = await add(user, at("09:00"), { title: "Run", durationMinutes: 30 });
    await add(user, at("09:00"), { title: "Taxes", durationMinutes: 30, startMinutes: 21 * 60 + 15 });
    await updateTodo(user, todo.id, { done: true }, at("09:30"));
    await remember(user, "struggle", "Your knee hurts after running.", at("09:30"));
    expect((await lookAfter(user, at("20:00"))).feedback).toBe(false);
    expect((await lookAfter(user, at("20:31"))).feedback).toBe(true);
    expect((await lookAfter(user, at("20:32"))).feedback).toBe(false);
    const { content } = await giveFeedback(user, at("20:40"));
    expect(content).toContain("1 of 2 done");
    expect(content).toContain("Taxes");
    expect(content).toContain("Your knee hurts");
  });
});
