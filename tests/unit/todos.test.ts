import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { createDemoUser } from "@/lib/server/auth";
import { activateChallenge, createChallenge } from "@/lib/server/challenges";
import { sendCheckIns } from "@/lib/server/check-ins";
import { sql } from "@/lib/server/db";
import { createJournalEntry, deleteJournalEntry, listJournal, updateJournalEntry } from "@/lib/server/journal";
import {
  createTodo, createTodoSchema, deleteTodo, listTodos, postponeTodo, replanTodos, updateTodo,
} from "@/lib/server/todos";

const zone = "America/Los_Angeles";
const day = DateTime.now().setZone(zone).plus({ days: 1 }).toISODate()!;
const at = (time: string) => DateTime.fromISO(`${day}T${time}`, { zone }).toJSDate();
const clock = (iso: string) => {
  const t = DateTime.fromISO(iso, { zone });
  return `${t.toISODate() === day ? "" : "+ "}${t.toFormat("HH:mm")}`;
};
const add = (user: { id: string; timezone: string }, now: Date, input: Record<string, unknown>) =>
  createTodo(user, createTodoSchema.parse(input), now);

describe("to-dos", () => {
  it("books free gaps, postpones into the next one and counts the move", async () => {
    const user = await createDemoUser(zone);
    const a = await add(user, at("09:00"), { title: "A", durationMinutes: 60 });
    const b = await add(user, at("09:00"), { title: "B", durationMinutes: 60 });
    expect([a, b].map((r) => clock(r.todo.scheduledAt))).toEqual(["09:00", "10:00"]);
    const later = await postponeTodo(user, a.todo.id, "later", at("09:05"));
    expect(clock(later.todo.scheduledAt)).toBe("11:00");
    expect(later.todo.postponedCount).toBe(1);
    const tomorrow = await postponeTodo(user, a.todo.id, "tomorrow", at("09:05"));
    expect(clock(tomorrow.todo.scheduledAt)).toBe("+ 08:00");
  });

  it("gives a high priority item today's last gap and moves the low priority one on", async () => {
    const user = await createDemoUser(zone);
    const low = await add(user, at("20:50"), { title: "Low", priority: 3, durationMinutes: 60 });
    const high = await add(user, at("20:50"), { title: "High", priority: 1, durationMinutes: 60 });
    expect(high.moved).toBe(1);
    expect(clock(high.todo.scheduledAt)).toBe("20:50");
    const moved = (await listTodos(user, at("20:50"))).find((t) => t.id === low.todo.id)!;
    expect(clock(moved.scheduledAt)).toBe("+ 08:00");
    expect(moved.postponedCount).toBe(0);
  });

  it("keeps clear of bet deadlines", async () => {
    const user = await createDemoUser(zone);
    const bet = await createChallenge(user, {
      title: "Run", why: "", category: "fitness", coachCheckIn: false, coachDueMinutes: 1260, days: 3, startOption: "tomorrow",
      tasks: [{ title: "Run 3 km", dueMinutes: 9 * 60 + 30, daysMask: 127, remindMinutes: 30 }],
      stakeCents: 10_000, latePenaltyPct: 5, lifelines: 1, charityId: "american-cancer-society", timezone: zone, source: "phone",
    });
    await activateChallenge(bet.challenge.id, { status: "demo" });
    const { todo } = await add(user, new Date(), { title: "Desk", durationMinutes: 90, date: day });
    expect(clock(todo.scheduledAt)).toBe("09:30");
  });

  it("replans overdue work by priority", async () => {
    const user = await createDemoUser(zone);
    await add(user, at("09:00"), { title: "Low", priority: 3, durationMinutes: 60 });
    await add(user, at("09:00"), { title: "High", priority: 1, durationMinutes: 60 });
    expect(await replanTodos(user, at("20:00"))).toEqual({ moved: 2, rolledOver: 0 });
    expect((await listTodos(user, at("20:00"))).map((t) => [t.title, clock(t.scheduledAt)])).toEqual([["High", "20:00"], ["Low", "21:00"]]);
  });

  it("reminds once, asks once when overdue, and starts over after a move", async () => {
    const user = await createDemoUser(zone);
    const { todo } = await add(user, at("09:00"), { title: "Call", date: day, startMinutes: 15 * 60, remindMinutes: 10 });
    const kinds = async () =>
      (await sql<{ kind: string }>("select kind from notifications where user_id = $1 order by created_at", [user.id])).map((r) => r.kind);
    await add(user, at("14:40"), { title: "Right now" });
    await sendCheckIns(at("14:41"));
    await sendCheckIns(at("14:45"));
    expect(await kinds()).toEqual([]);
    await sendCheckIns(at("14:51"));
    await sendCheckIns(at("14:52"));
    expect(await kinds()).toEqual(["todo_reminder"]);
    const [now] = (await listTodos(user, at("15:00"))).filter((t) => t.title === "Right now");
    await deleteTodo(user, now.id);
    await sendCheckIns(at("15:31"));
    await sendCheckIns(at("15:32"));
    expect(await kinds()).toEqual(["todo_reminder", "todo_overdue"]);
    const moved = await postponeTodo(user, todo.id, "later", at("15:35"));
    await sendCheckIns(new Date(Date.parse(moved.todo.scheduledAt) - 60_000));
    expect((await kinds()).filter((k) => k === "todo_reminder")).toHaveLength(2);
    await updateTodo(user, todo.id, { done: true }, at("16:20"));
    const count = (await kinds()).length;
    await sendCheckIns(at("18:00"));
    expect(await kinds()).toHaveLength(count);
  });

  it("completes, reopens, rejects past times and hides other people's to-dos", async () => {
    const [user, other] = [await createDemoUser(zone), await createDemoUser(zone)];
    const { todo } = await add(user, at("09:00"), { title: "Mine" });
    expect((await updateTodo(user, todo.id, { done: true }, at("09:10"))).doneAt).toBe(at("09:10").toISOString());
    await expect(postponeTodo(user, todo.id, "later", at("09:11"))).rejects.toMatchObject({ status: 409 });
    expect(await updateTodo(user, todo.id, { done: false }, at("09:12"))).toMatchObject({ status: "open", doneAt: null });
    await expect(updateTodo(user, todo.id, { date: day, startMinutes: 60 }, at("09:12"))).rejects.toMatchObject({ status: 400 });
    for (const attempt of [updateTodo(other, todo.id, { done: true }), postponeTodo(other, todo.id, "later"), deleteTodo(other, todo.id)]) {
      await expect(attempt).rejects.toMatchObject({ status: 404 });
    }
    await deleteTodo(user, todo.id);
    expect(await listTodos(user, at("09:13"))).toEqual([]);
  });
});

describe("journal", () => {
  it("files entries under the user's local day and keeps them private", async () => {
    const [user, other] = [await createDemoUser(zone), await createDemoUser(zone)];
    const entry = await createJournalEntry(user, { body: "Good day", mood: 4 }, at("23:30"));
    expect(entry).toMatchObject({ date: day, mood: 4, body: "Good day" });
    expect(await updateJournalEntry(user.id, entry.id, { body: "Great day", mood: 5 })).toMatchObject({ body: "Great day", mood: 5 });
    expect(await listJournal(other.id)).toEqual([]);
    await expect(updateJournalEntry(other.id, entry.id, { body: "x", mood: null })).rejects.toMatchObject({ status: 404 });
    await expect(deleteJournalEntry(other.id, entry.id)).rejects.toMatchObject({ status: 404 });
    await deleteJournalEntry(user.id, entry.id);
    expect(await listJournal(user.id)).toEqual([]);
  });
});
