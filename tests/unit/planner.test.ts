import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { betInterval, findSlot, placeItem, replanDay, type PlanItem } from "@/lib/planner";
import { parseQuickTodo } from "@/lib/quick-todo";

const zone = "America/Los_Angeles";
const at = (time: string, day = "2026-03-10") => DateTime.fromISO(`${day}T${time}`, { zone }).toMillis();
const show = (ms: number | null | undefined) => (ms == null ? ms : DateTime.fromMillis(ms, { zone }).toFormat("MM-dd HH:mm"));
const item = (id: string, time: string, priority: 1 | 2 | 3, durationMinutes = 60, extra: Partial<PlanItem> = {}): PlanItem => ({
  id, priority, durationMinutes, scheduledAt: at(time), fixed: false, ...extra,
});

describe("findSlot", () => {
  it("uses the first gap that is long enough and rounds to five minutes", () => {
    const busy = [{ start: at("10:00"), end: at("11:00") }, { start: at("11:20"), end: at("12:00") }];
    expect(show(findSlot({ after: at("10:02"), durationMinutes: 15, busy, zone }))).toBe("03-10 11:00");
    expect(show(findSlot({ after: at("10:02"), durationMinutes: 30, busy, zone }))).toBe("03-10 12:00");
    expect(show(findSlot({ after: at("13:02"), durationMinutes: 30, busy, zone }))).toBe("03-10 13:05");
  });

  it("stays inside waking hours, rolls to the next morning, and survives a clock change", () => {
    expect(show(findSlot({ after: at("05:00"), durationMinutes: 30, busy: [], zone }))).toBe("03-10 08:00");
    expect(show(findSlot({ after: at("21:45"), durationMinutes: 30, busy: [], zone }))).toBe("03-11 08:00");
    expect(findSlot({ after: at("21:45"), durationMinutes: 30, busy: [], zone, days: 1 })).toBeNull();
    expect(show(findSlot({ after: at("23:00", "2026-03-07"), durationMinutes: 30, busy: [], zone }))).toBe("03-08 08:00");
  });
});

describe("placeItem", () => {
  it("prefers a free gap to moving anything", () => {
    const result = placeItem(item("a", "09:00", 1), [item("b", "10:00", 3)], [], at("10:00"), zone);
    expect(show(result?.scheduledAt)).toBe("03-10 11:00");
    expect(result?.displaced).toEqual([]);
  });

  it("takes a lower priority slot on a full day and moves that item on", () => {
    const others = [item("mid", "20:00", 2), item("low", "21:00", 3)];
    const result = placeItem(item("top", "09:00", 1), others, [], at("20:00"), zone)!;
    expect(show(result.scheduledAt)).toBe("03-10 20:00");
    expect(result.displaced.map((m) => [m.id, show(m.scheduledAt)])).toEqual([["mid", "03-11 08:00"]]);
  });

  it("never moves equal priority, fixed items or bet deadlines", () => {
    const others = [item("peer", "20:00", 1), item("fixed", "21:00", 3, 30, { fixed: true })];
    const result = placeItem(item("top", "09:00", 1, 30), others, [betInterval(at("22:00"))], at("20:00"), zone)!;
    expect(show(result.scheduledAt)).toBe("03-11 08:00");
    expect(result.displaced).toEqual([]);
  });
});

describe("replanDay", () => {
  it("does the highest priorities first, fills gaps with short items and rolls the rest over", () => {
    const items = [item("low-long", "09:00", 3, 120), item("low-short", "09:30", 3, 30), item("high", "19:00", 1, 60)];
    const moves = replanDay(items, [betInterval(at("21:00"))], at("19:30"), zone);
    expect(Object.fromEntries(moves.map((m) => [m.id, show(m.scheduledAt)]))).toEqual({
      high: "03-10 19:30",
      "low-short": "03-10 21:00",
      "low-long": "03-11 08:00",
    });
  });

  it("leaves fixed and future items alone and reports nothing when nothing changes", () => {
    const fixed = item("dentist", "15:00", 3, 60, { fixed: true });
    const future = { ...item("later", "09:00", 1), scheduledAt: at("09:00", "2026-03-12") };
    const moves = replanDay([fixed, future, item("a", "09:00", 2)], [], at("14:30"), zone);
    expect(moves.map((m) => [m.id, show(m.scheduledAt)])).toEqual([["a", "03-10 16:00"]]);
    expect(replanDay([item("a", "14:30", 2)], [], at("14:30"), zone)).toEqual([]);
  });
});

describe("parseQuickTodo", () => {
  it.each([
    ["Call mom tomorrow at 3pm for 20 min urgent", { title: "Call mom", startMinutes: 900, tomorrow: true, durationMinutes: 20, priority: 1 }],
    ["Gym 18:30 1.5h", { title: "Gym", startMinutes: 1110, tomorrow: false, durationMinutes: 90, priority: null }],
    ["clean desk whenever", { title: "clean desk", startMinutes: null, tomorrow: false, durationMinutes: null, priority: 3 }],
    ["Lunch at 12:15 am", { title: "Lunch", startMinutes: 15, tomorrow: false, durationMinutes: null, priority: null }],
    ["Read 20 pages", { title: "Read 20 pages", startMinutes: null, tomorrow: false, durationMinutes: null, priority: null }],
    ["tomorrow", { title: "tomorrow", startMinutes: null, tomorrow: true, durationMinutes: null, priority: null }],
  ])("reads %s", (text, expected) => expect(parseQuickTodo(text)).toEqual(expected));
});
