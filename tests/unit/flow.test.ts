import { describe, expect, it } from "vitest";
import { createDemoUser } from "@/lib/server/auth";
import {
  activateChallenge,
  buildView,
  checkInTask,
  coachCheckIn,
  createChallenge,
  ledgerFor,
  loadBundle,
  quitChallenge,
  timeTravel,
  userStats,
  type CreateChallengeInput,
} from "@/lib/server/challenges";
import { sql } from "@/lib/server/db";
import { confirmPairing, pollPairing, quickBet, startPairing } from "@/lib/server/watch";

const TZ = "America/Los_Angeles";

const input: CreateChallengeInput = {
  title: "Run every morning",
  why: "Energy",
  category: "fitness",
  tasks: [{ title: "Run 3 km", dueMinutes: 7 * 60 + 30, daysMask: 127, remindMinutes: 30 }],
  coachCheckIn: true,
  coachDueMinutes: 21 * 60,
  days: 3,
  startOption: "tomorrow",
  stakeCents: 10_000,
  latePenaltyPct: 5,
  lifelines: 1,
  charityId: "american-cancer-society",
  timezone: TZ,
  source: "phone",
};

async function startBet(overrides: Partial<CreateChallengeInput> = {}) {
  const user = await createDemoUser(TZ);
  const created = await createChallenge(user, { ...input, ...overrides });
  await activateChallenge(created.challenge.id, { status: "demo" });
  const bundle = (await loadBundle(created.challenge.id))!;
  return { user, id: created.challenge.id, bundle };
}

describe("bet lifecycle against Postgres", () => {
  it("creates a pending bet with a coach task and activates it", async () => {
    const user = await createDemoUser(TZ);
    const created = await createChallenge(user, input);
    expect(created.challenge.status).toBe("pending_payment");
    expect(created.tasks.map((t) => t.kind)).toEqual(["task", "coach"]);
    expect(await activateChallenge(created.challenge.id, { status: "demo" })).toBe(true);
    expect(await activateChallenge(created.challenge.id, { status: "demo" })).toBe(false);
    const view = buildView((await loadBundle(created.challenge.id))!);
    expect(view.status).toBe("active");
    expect(view.dayIndex).toBe(-1);
    expect(view.nextDeadline?.title).toBe("Run 3 km");
    const ledger = await ledgerFor(created.challenge.id);
    expect(ledger.map((l) => l.kind)).toEqual(["stake"]);
  });

  it("takes a late penalty, accepts a late check-in and refunds the rest on completion", async () => {
    const { user, id, bundle } = await startBet();
    const run = bundle.tasks.find((t) => t.kind === "task")!;

    await timeTravel(user.id, id, "next_deadline");
    let view = buildView((await loadBundle(id))!);
    expect(view.forfeitedCents).toBe(500);
    expect(view.today?.tasks.find((t) => t.id === run.id)?.status).toBe("overdue");

    expect((await checkInTask(user.id, id, run.id)).status).toBe("late");
    await expect(checkInTask(user.id, id, run.id)).rejects.toMatchObject({ status: 409 });
    expect(await coachCheckIn(user.id)).toBe(1);

    for (let day = 0; day < 2; day++) {
      await timeTravel(user.id, id, "next_day");
      expect((await checkInTask(user.id, id, run.id)).status).toBe("done");
      expect(await coachCheckIn(user.id)).toBe(1);
    }

    await timeTravel(user.id, id, "end");
    view = buildView((await loadBundle(id))!);
    expect(view.status).toBe("completed");
    expect(view.refundedCents).toBe(9_500);
    expect(view.streak).toBe(3);

    const ledger = await ledgerFor(id);
    expect(ledger.map((l) => l.kind)).toEqual(["stake", "penalty", "refund"]);
    expect(ledger[1]).toMatchObject({ amountCents: 500, charityCents: 350, platformCents: 150 });
    expect(ledger[2].amountCents).toBe(9_500);

    const stats = await userStats(user.id);
    expect(stats).toMatchObject({ completed: 1, donatedCents: 350, refundedCents: 9_500 });
  });

  it("fails the bet after too many missed days and donates what is left", async () => {
    const { user, id } = await startBet({ lifelines: 0, latePenaltyPct: 0 });
    await timeTravel(user.id, id, "end");
    const view = buildView((await loadBundle(id))!);
    expect(view.status).toBe("failed");
    const forfeit = (await ledgerFor(id)).find((l) => l.kind === "forfeit")!;
    expect(forfeit).toMatchObject({ amountCents: 10_000, charityCents: 7_000, platformCents: 3_000 });
    const notes = await sql<{ kind: string }>("select kind from notifications where user_id = $1", [user.id]);
    expect(notes.map((n) => n.kind)).toContain("failed");
  });

  it("donates the remaining stake when the user quits", async () => {
    const { user, id } = await startBet({ stakeCents: 5_000 });
    expect(await quitChallenge(user.id, id)).toBe("quit");
    const view = buildView((await loadBundle(id))!);
    expect(view.status).toBe("quit");
    expect(view.atStakeCents).toBe(0);
    const forfeit = (await ledgerFor(id)).find((l) => l.kind === "forfeit")!;
    expect(forfeit).toMatchObject({ amountCents: 5_000, charityCents: 3_500, platformCents: 1_500 });
    await expect(quitChallenge(user.id, id)).rejects.toMatchObject({ status: 409 });
  });

  it("takes the deposit in steps with a warning each time, and never gives a step back", async () => {
    const { user, id, bundle } = await startBet({ days: 5, lifelines: 0, latePenaltyPct: 0, coachCheckIn: false, forfeitPlan: "steps", forfeitSteps: 4 });
    const run = bundle.tasks[0];
    await timeTravel(user.id, id, "next_day");
    await timeTravel(user.id, id, "next_day");
    let view = buildView((await loadBundle(id))!);
    expect(view).toMatchObject({ status: "active", atStakeCents: 7_500, forfeitedCents: 2_500, nextMissCents: 2_500 });
    for (let d = 0; d < 4; d++) {
      expect((await checkInTask(user.id, id, run.id)).status).toBe("done");
      await timeTravel(user.id, id, "next_day");
    }
    view = buildView((await loadBundle(id))!);
    expect(view).toMatchObject({ status: "completed", refundedCents: 7_500 });
    expect((await ledgerFor(id)).map((l) => [l.kind, l.amountCents, l.charityCents])).toEqual([
      ["stake", 10_000, 0], ["forfeit", 2_500, 1_750], ["refund", 7_500, 0],
    ]);
    const [note] = await sql<{ body: string }>("select body from notifications where user_id = $1 and kind = 'taken'", [user.id]);
    expect(note.body).toContain("$25 taken (step 1 of 4) and it doesn't come back. $75 is still yours. Your next missed day takes $25.");
  });

  it("has no way out of a rigid goal once the deposit is in", async () => {
    const { user, id } = await startBet({ rigid: true });
    await expect(quitChallenge(user.id, id)).rejects.toMatchObject({ status: 403 });
    expect(buildView((await loadBundle(id))!)).toMatchObject({ status: "active", rigid: true, atStakeCents: 10_000 });
    const draft = await createChallenge(user, { ...input, rigid: true });
    expect(await quitChallenge(user.id, draft.challenge.id)).toBe("cancelled");
  });

  it("does not let one user touch another user's bet", async () => {
    const { id, bundle } = await startBet();
    const stranger = await createDemoUser(TZ);
    await expect(checkInTask(stranger.id, id, bundle.tasks[0].id)).rejects.toMatchObject({ status: 404 });
    await expect(quitChallenge(stranger.id, id)).rejects.toMatchObject({ status: 404 });
  });
});

describe("watch pairing and quick bets", () => {
  it("pairs a watch with a code and returns a token exactly once", async () => {
    const user = await createDemoUser(TZ);
    const pairing = await startPairing("wearos", "Pixel Watch");
    expect(pairing.code).toMatch(/^\d{6}$/);
    expect((await pollPairing(pairing.pairingId, pairing.pollSecret)).status).toBe("pending");
    await confirmPairing(user.id, pairing.code);
    const confirmed = await pollPairing(pairing.pairingId, pairing.pollSecret);
    expect(confirmed.status).toBe("confirmed");
    if (confirmed.status !== "confirmed") throw new Error("expected a confirmed pairing");
    expect(confirmed.token.startsWith("ftw_")).toBe(true);
    await expect(pollPairing(pairing.pairingId, pairing.pollSecret)).rejects.toMatchObject({ status: 410 });
    await expect(pollPairing(pairing.pairingId, "wrong-secret-wrong-secret")).rejects.toMatchObject({ status: 404 });
  });

  it("places a demo quick bet from the watch", async () => {
    const user = await createDemoUser(TZ);
    const result = await quickBet(user, {
      templateId: "workout",
      days: 7,
      stakeCents: 2_500,
      charityId: "st-jude",
      startTomorrow: true,
    });
    expect(result.status).toBe("active");
    expect(result.message).toMatch(/First deadline: tomorrow 8:00 PM/);
  });
});
