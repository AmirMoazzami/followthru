import { describe, expect, it } from "vitest";
import { addAffirmation, countAffirmation, deleteAffirmation, listAffirmations, updateAffirmation } from "@/lib/server/affirmations";
import { createDemoUser } from "@/lib/server/auth";

const day = "2026-12-24";
const next = "2026-12-25";
let n = 0;
const tap = (user: string, id: string, delta: number, date = day, batch = `batch-${(n += 1)}-x`) => countAffirmation(user, id, { date, delta, batch });

describe("affirmations", () => {
  it("counts up and down per day, never below zero, and keeps an all-time count", async () => {
    const user = await createDemoUser("UTC");
    const id = await addAffirmation(user.id, { body: "I follow through.", dailyGoal: 10 });
    await tap(user.id, id, 5);
    await tap(user.id, id, -2);
    await tap(user.id, id, 4, next);
    expect(await listAffirmations(user.id, day)).toEqual([{ id, body: "I follow through.", dailyGoal: 10, today: 3, total: 7, batch: "batch-2-x" }]);
    await tap(user.id, id, -9);
    expect(await listAffirmations(user.id, day)).toMatchObject([{ today: 0, total: 4 }]);
    await updateAffirmation(user.id, id, { dailyGoal: 0 });
    expect(await listAffirmations(user.id, next)).toMatchObject([{ body: "I follow through.", dailyGoal: 0, today: 4 }]);
  });

  it("counts the same taps once when they are sent again, and says which were counted last", async () => {
    const user = await createDemoUser("UTC");
    const id = await addAffirmation(user.id, { body: "I am calm.", dailyGoal: 0 });
    expect(await listAffirmations(user.id, day)).toMatchObject([{ today: 0, batch: null }]);
    await tap(user.id, id, 7, day, "same-batch");
    await tap(user.id, id, 7, day, "same-batch");
    expect(await listAffirmations(user.id, day)).toMatchObject([{ today: 7, batch: "same-batch" }]);
    expect(await listAffirmations(user.id, next)).toMatchObject([{ today: 0, total: 7, batch: null }]);
  });

  it("belongs to one person", async () => {
    const [mine, other] = [await createDemoUser("UTC"), await createDemoUser("UTC")];
    const id = await addAffirmation(mine.id, { body: "Mine.", dailyGoal: 0 });
    await expect(tap(other.id, id, 1)).rejects.toMatchObject({ status: 404 });
    await expect(updateAffirmation(other.id, id, { body: "x" })).rejects.toMatchObject({ status: 404 });
    await expect(deleteAffirmation(other.id, id)).rejects.toMatchObject({ status: 404 });
    expect(await listAffirmations(other.id, day)).toEqual([]);
    await deleteAffirmation(mine.id, id);
    expect(await listAffirmations(mine.id, day)).toEqual([]);
  });
});
