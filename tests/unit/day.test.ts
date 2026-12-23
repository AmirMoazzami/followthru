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
import { act, checkIns, sendCheckIns } from "@/lib/server/check-ins";
import { activateChallenge, createChallenge } from "@/lib/server/challenges";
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

  it("puts everything back when told to keep the times, and leaves it alone that day", async () => {
    const user = await createDemoUser(zone);
    await add(user, at("09:00"), { title: "Low", priority: 3, durationMinutes: 60 });
    await add(user, at("09:00"), { title: "High", priority: 1, durationMinutes: 60, startMinutes: 12 * 60 });
    const before = await listTodos(user, at("09:00"));
    await catchUp(user, at("10:16"));
    const [note] = (await checkIns(user, at("10:17"))).filter((c) => c.kind === "rebuilt");
    expect(note).toMatchObject({ title: "I rearranged your day", actions: [{ id: "keep", label: "Keep my times" }] });
    expect(note.body).toContain("before 10:00 PM");
    expect(await act(user, { action: "keep", rebuildId: note.rebuildId }, at("10:18"))).toContain("back the way they were");
    expect(await listTodos(user, at("10:18"))).toEqual(before);
    expect(await catchUp(user, at("10:40"))).toBeNull();
    await expect(act(user, { action: "keep", rebuildId: note.rebuildId }, at("10:41"))).rejects.toMatchObject({ status: 409 });
    // Tomorrow it is carried over like anything else.
    expect((await catchUp(user, at("08:01", 1)))?.missed).toEqual(["Low", "High"]);
  });

  it("carries a whole missed day over, most important first, and counts it when the day starts", async () => {
    const user = await createDemoUser(zone);
    await add(user, at("09:00", -1), { title: "Small", priority: 3, durationMinutes: 30, startMinutes: 21 * 60 + 15 });
    await add(user, at("09:00", -1), { title: "Big", priority: 1, durationMinutes: 30, startMinutes: 21 * 60 + 30 });
    await add(user, at("09:00", -1), { title: "New today", priority: 2, durationMinutes: 30, date: day });
    await catchUp(user, at("08:00"));
    expect(await plan(user, at("08:00"))).toEqual({ Big: "08:00", "New today": "08:30", Small: "09:00" });
    const [note] = (await checkIns(user, at("08:01"))).filter((c) => c.kind === "rebuilt");
    expect(note).toMatchObject({ title: "Yesterday carries over", actions: [{ id: "start_day", label: "Start my day" }] });
    expect(await act(user, { action: "start_day" }, at("08:10"))).toBe("3 things today, 2 carried over. First: Big.");
  });

  it("asks at the start, snoozes, checks back and starts from the answer", async () => {
    const user = await createDemoUser(zone);
    const { todo } = await add(user, at("09:00"), { title: "Write", durationMinutes: 30, startMinutes: 10 * 60 });
    await add(user, at("09:00"), { title: "Next", durationMinutes: 30, startMinutes: 10 * 60 + 30 });
    const asks = async (now: Date) => (await checkIns(user, now)).filter((c) => c.todoId === todo.id && c.kind === "start");
    expect(await asks(at("09:30"))).toMatchObject([{ title: "Time for Write", at: at("10:00").toISOString() }]);
    expect(await act(user, { action: "snooze", todoId: todo.id }, at("10:01"))).toBe("Snoozed. I'll check back at 10:20 AM.");
    // What followed it makes room, and the question comes back in other words.
    expect((await plan(user, at("10:01"))).Write).toBe("10:20");
    expect(await asks(at("10:02"))).toMatchObject([{ title: "Ready to continue your day?", at: at("10:20").toISOString() }]);
    expect(await act(user, { action: "on_it", todoId: todo.id }, at("10:12"))).toBe("You're on: Write until 10:42 AM.");
    expect(await asks(at("10:13"))).toEqual([]);
    expect((await listTodos(user, at("10:13"))).find((t) => t.id === todo.id)).toMatchObject({ startedAt: at("10:12").toISOString(), snoozedCount: 0 });
    // Snoozing right before bed can't run past it, so it moves on.
    await updateTodo(user, todo.id, { date: day, startMinutes: 21 * 60 + 30 }, at("20:00"));
    expect(await act(user, { action: "snooze", todoId: todo.id }, at("21:31"))).toMatch(/^Moved to .+ at 8:00 AM\.$/);
  });

  it("puts a goal that can still be saved before everything else", async () => {
    const user = await createDemoUser(zone);
    const { challenge, tasks } = await createChallenge(user, {
      title: "Run", why: "", category: "fitness", coachCheckIn: false, coachDueMinutes: 1260, days: 5, startOption: "tomorrow",
      tasks: [{ title: "Run 3 km", dueMinutes: 8 * 60 + 30, daysMask: 127, remindMinutes: 30 }],
      stakeCents: 10_000, latePenaltyPct: 5, lifelines: 1, charityId: "american-cancer-society", timezone: zone, source: "phone",
    });
    await activateChallenge(challenge.id, { status: "demo" });
    const about = { challengeId: challenge.id, taskId: tasks[0].id };
    await add(user, at("08:00"), { title: "Mail", durationMinutes: 30, startMinutes: 9 * 60 });
    const goals = async (now: Date) => (await checkIns(user, now)).filter((c) => c.kind === "goal").map((c) => c.title);
    expect((await goals(at("07:55")))[0]).toBe("Run 3 km: due 8:30 AM");
    expect(await act(user, { action: "snooze", ...about }, at("08:01"))).toBe("I'll ask again at 8:11 AM. It's still due at 8:30 AM.");
    expect(await goals(at("08:02"))).toContain("Ready to continue your day?");
    await expect(act(user, { action: "snooze", ...about }, at("08:25"))).rejects.toMatchObject({ status: 409 });
    await catchUp(user, at("09:46"));
    expect(await plan(user, at("09:46"))).toEqual({ Mail: "10:20" });
    const [note] = (await checkIns(user, at("09:47"))).filter((c) => c.kind === "rebuilt");
    expect(note.body).toContain("First, your goal: Run 3 km.");
    expect(await act(user, { action: "done", ...about }, at("09:50"))).toContain("No strike today");
  });

  it("sends each check-in once", async () => {
    const user = await createDemoUser(zone);
    await add(user, at("09:00"), { title: "Write", durationMinutes: 30, startMinutes: 10 * 60, remindMinutes: 10 });
    const sent = async () => (await sql<{ id: string }>("select id from check_ins_sent where user_id = $1 order by sent_at", [user.id])).map((r) => r.id.split(":")[0]);
    for (const time of ["09:45", "09:51", "09:52", "10:00", "10:01", "10:30", "10:31"]) await sendCheckIns(at(time));
    expect(await sent()).toEqual(["soon", "start", "check"]);
    await updateDaySettings(user.id, { checkIns: false });
    expect((await checkIns(user, at("09:55"))).map((c) => c.kind)).not.toContain("start");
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

  it("knows what is still on today's list when no AI answers", async () => {
    const user = await createDemoUser(zone);
    const ask = async (now: Date) => (await handleCoachMessage(user, "What should I do today?", false, now)).reply.content;
    expect(await ask(at("09:00"))).toContain("No active goal yet");
    const { todo } = await add(user, at("09:00"), { title: "Call the bank", durationMinutes: 30, startMinutes: 10 * 60 });
    expect(await ask(at("09:00"))).toContain("- Call the bank: planned for 10:00 AM");

    const { challenge } = await createChallenge(user, {
      title: "Run", why: "", category: "fitness", coachCheckIn: false, coachDueMinutes: 1260, days: 5, startOption: "tomorrow",
      tasks: [{ title: "Run 3 km", dueMinutes: 8 * 60, daysMask: 127, remindMinutes: 30 }],
      stakeCents: 10_000, latePenaltyPct: 5, lifelines: 1, charityId: "american-cancer-society", timezone: zone, source: "phone",
    });
    await activateChallenge(challenge.id, { status: "demo" });
    const today = DateTime.now().setZone(zone).set({ hour: 9, minute: 0 }).toJSDate();
    await updateTodo(user, todo.id, { date: day, startMinutes: 11 * 60 }, today);
    expect(await ask(at("07:00"))).toMatch(/- Run 3 km: due .*\n- Call the bank: planned for 11:00 AM/);
    await updateTodo(user, todo.id, { done: true }, at("07:10"));
    expect(await ask(at("07:15"))).not.toContain("Call the bank");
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
