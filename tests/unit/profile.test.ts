import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as createGoal } from "@/app/api/challenges/route";
import { createDemoUser, createSession, type User } from "@/lib/server/auth";
import { createChallenge, loadBundle, type CreateChallengeInput } from "@/lib/server/challenges";
import { deleteAccount } from "@/lib/server/account";
import { builtinReply } from "@/lib/server/coach";
import { sql } from "@/lib/server/db";
import { coachRecord, goalRecord, profilePatch, profileView, publicProfile, showWin, themeOf, updateProfile } from "@/lib/server/profile";

const input: CreateChallengeInput = {
  title: "Run every morning", why: "Secret reason", category: "fitness", tasks: [{ title: "Run", dueMinutes: 600, daysMask: 127, remindMinutes: 30 }],
  coachCheckIn: false, coachDueMinutes: 1260, days: 7, startOption: "tomorrow", stakeCents: 12_300, latePenaltyPct: 5, lifelines: 1,
  charityId: "american-cancer-society", timezone: "UTC", source: "phone",
};
type Day = "done" | "late" | "missed" | "excused";
const days = (n: number, status: Day = "done"): Day[] => Array.from({ length: n }, () => status);

async function person(): Promise<User> {
  const user = await createDemoUser("UTC");
  await sql("update users set provider = 'email', email = $2, name = 'Real Name' where id = $1", [user.id, `${user.id}@private.example`]);
  return { ...user, provider: "email" };
}

let minute = 0;
/** A goal that already ended, one task a day, starting on 1 January. */
async function past(user: User, status: string, log: Day[], money: "live" | "test" | "demo" = "live", over: Partial<CreateChallengeInput> = {}) {
  const { challenge, tasks } = await createChallenge(user, { ...input, days: log.length, ...over });
  await sql(
    `update challenges set status = $2, start_date = '2026-01-01', activated_at = '2025-12-31T12:00:00Z', ended_at = '2026-03-01T00:00:00Z'::timestamptz + make_interval(mins => $3::int),
            payment_mode = $4, payment_live = $5, payment_status = 'refunded' where id = $1`,
    [challenge.id, status, ++minute, money === "demo" ? "demo" : "stripe", money === "demo" ? null : money === "live"],
  );
  for (const [i, state] of log.entries()) {
    await sql("insert into task_days (id, challenge_id, task_id, local_date, status) values ($1, $2, $3, '2026-01-01'::date + $4::int, $5)", [`td_${challenge.id}_${i}`, challenge.id, tasks[0].id, i, state]);
  }
  return challenge.id;
}
const record = async (id: string) => goalRecord((await loadBundle(id))!);

beforeEach(() => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_unit");
});

describe("one goal", () => {
  it("is read from its check-ins", async () => {
    const user = await person();
    const id = await past(user, "completed", ["excused", "done", "done", "late", "missed", "done", "done"]);
    expect(await record(id)).toMatchObject({ result: "won", keptDays: 4, onTime: 4, due: 6, longestStreak: 3, practice: false, startedOn: "2026-01-01" });
  });

  it("is lost when it failed, was quit, or only ran out its days", async () => {
    const user = await person();
    expect((await record(await past(user, "failed", ["done", "missed", "missed"]))).result).toBe("lost");
    expect((await record(await past(user, "quit", days(3)))).result).toBe("lost");
    expect((await record(await past(user, "completed", ["done", ...days(4, "missed")]))).result).toBe("lost");
    expect((await record(await past(user, "completed", days(3, "excused")))).result).toBeNull();
  });

  it("doesn't count as won when the bank took the deposit back", async () => {
    const user = await person();
    const id = await past(user, "completed", days(7));
    for (const [status, result] of [["open", null], ["lost", null], ["won", "won"]] as const) {
      await sql("update challenges set dispute_status = $2 where id = $1", [id, status]);
      expect((await record(id)).result).toBe(result);
    }
  });
});

describe("a rank", () => {
  it("doesn't care how big the deposit was", async () => {
    const [small, big] = [await person(), await person()];
    await past(small, "completed", days(30), "live", { stakeCents: 500 });
    await past(big, "completed", days(30), "live", { stakeCents: 100_000 });
    expect((await profileView(small.id)).score).toEqual((await profileView(big.id)).score);
  });

  it("comes from real deposits once those are on, and from practice before", async () => {
    const user = await person();
    await past(user, "completed", days(30), "demo");
    await past(user, "completed", days(30), "test");
    await past(user, "completed", days(7), "live");
    expect(await profileView(user.id)).toMatchObject({ practice: false, score: { won: 1, keptDays: 7 }, wins: [{ practice: false }] });
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_unit");
    expect(await profileView(user.id)).toMatchObject({ practice: true, score: { won: 3, keptDays: 67 } });
  });

  it("opens a 4th lifeline at Unshaken, for goals of 14 days or more", async () => {
    const user = await person();
    const { token } = await createSession(user.id, "app", {});
    const create = async (over: object) => {
      const body = JSON.stringify({ ...input, days: 14, lifelines: 4, ...over });
      const res = await createGoal(new Request("http://localhost/api/challenges", { method: "POST", body, headers: { authorization: `Bearer ${token}` } }), undefined as never);
      return res.status;
    };
    await past(user, "completed", days(90), "demo");
    expect(await create({})).toBe(403);
    await past(user, "completed", days(90), "live");
    expect(await create({ days: 13 })).toBe(400);
    expect(await create({ lifelines: 5 })).toBe(400);
    expect(await create({})).toBe(201);
    expect(await create({ lifelines: 3, days: 7 })).toBe(201);
  });

  it("opens the colors at Word Keeper", async () => {
    const user = await person();
    await expect(updateProfile(user.id, { theme: "tide" })).rejects.toMatchObject({ status: 403 });
    expect(await themeOf(user.id)).toBe("volt");
    await past(user, "completed", days(30));
    await updateProfile(user.id, { theme: "tide" });
    expect(await themeOf(user.id)).toBe("tide");
  });

  it("gives the coach past wins to bring up", async () => {
    const user = await person();
    await past(user, "failed", ["missed", "missed"]);
    expect(await coachRecord(user.id)).toBeNull();
    await past(user, "completed", days(7));
    const known = (await coachRecord(user.id))!;
    expect(known.text).toContain('1 won, 1 lost');
    expect(known.text).toContain('"Run every morning" (7 days, 7 of 7 tasks on time, their reason on day 1: Secret reason)');
    expect(known.text).not.toContain("123");
    const reply = builtinReply({ userId: user.id, userName: "Sam", timezone: "UTC", challenges: [], now: new Date(), lastWin: known.lastWin }, "I need a new goal", "chat");
    expect(reply).toContain('7 days of "Run every morning"');
  });
});

describe("the public page", () => {
  const slugOf = (path: string | null) => path!.replace("/p/", "");

  it("is off until it is turned on, needs a name, and comes back at the same link", async () => {
    const user = await person();
    expect(await profileView(user.id)).toMatchObject({ public: false, path: null, name: "" });
    await expect(updateProfile(user.id, { public: true })).rejects.toMatchObject({ status: 400 });
    const on = await updateProfile(user.id, { public: true, name: "Sam" });
    expect(on.path).toMatch(/^\/p\/[\w-]{12}$/);
    expect(await publicProfile(slugOf(on.path))).toMatchObject({ name: "Sam", theme: "volt", wins: [] });
    expect(await updateProfile(user.id, { public: false })).toMatchObject({ public: false, path: null });
    expect(await publicProfile(slugOf(on.path))).toBeNull();
    expect((await updateProfile(user.id, { public: true })).path).toBe(on.path);
    expect(await publicProfile("nobody-has-this")).toBeNull();
    expect(await publicProfile("' or 1=1")).toBeNull();
  });

  it("never counts or shows sample and test money", async () => {
    const user = await person();
    const demo = await past(user, "completed", days(30), "demo");
    const test = await past(user, "completed", days(30), "test");
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    const { path, score } = await updateProfile(user.id, { public: true, name: "Sam" });
    expect(score.won).toBe(2);
    for (const id of [demo, test]) await expect(showWin(user.id, id, true)).rejects.toMatchObject({ status: 409 });
    await sql("update challenges set on_profile = true where user_id = $1", [user.id]);
    expect(await publicProfile(slugOf(path))).toMatchObject({ score: { won: 0, lost: 0, onTime: 0, due: 0, longestStreak: 0, keptDays: 0 }, wins: [] });
  });

  it("shows a goal only when its owner picks it, and never anything private", async () => {
    const [user, other] = [await person(), await person()];
    const won = await past(user, "completed", days(7));
    const lost = await past(user, "failed", days(3, "missed"));
    const slug = slugOf((await updateProfile(user.id, { public: true, name: "Sam" })).path);
    const before = (await publicProfile(slug))!;
    expect(before).toMatchObject({ score: { won: 1, lost: 1 }, wins: [] });
    expect(JSON.stringify(before)).not.toMatch(/secret|run every/i);

    await expect(showWin(other.id, won, true)).rejects.toMatchObject({ status: 404 });
    await expect(showWin(user.id, lost, true)).rejects.toMatchObject({ status: 409 });
    await showWin(user.id, won, true);
    const after = (await publicProfile(slug))!;
    expect(after.wins).toEqual([{ id: won, title: "Run every morning", why: "Secret reason", days: 7, onTime: 7, due: 7 }]);
    expect(Object.keys(after).sort()).toEqual(["name", "score", "theme", "wins"]);
    expect(JSON.stringify(after)).not.toMatch(/private\.example|Real Name|12_?300|123|usr_/);
    await showWin(user.id, won, false);
    expect((await publicProfile(slug))!.wins).toEqual([]);
  });

  it("takes names in any language, but nothing that looks like a link", () => {
    for (const name of ["Sam", "امیر", "Zoë O'Neil-Smith", "李 雷", "J.R. 2"]) expect(profilePatch.safeParse({ name }).success).toBe(true);
    for (const name of ["", "   ", "http://x.co", "a@b.co", "<b>Sam</b>", "x".repeat(41)]) expect(profilePatch.safeParse({ name }).success).toBe(false);
  });

  it("goes away with the account, also when payment records stay", async () => {
    const user = await person();
    const id = await past(user, "completed", days(7));
    await sql("update challenges set stripe_payment_intent_id = 'pi_' || id where id = $1", [id]);
    const slug = slugOf((await updateProfile(user.id, { public: true, name: "Sam" })).path);
    await showWin(user.id, id, true);
    await deleteAccount(user, { confirm: "DELETE" });
    expect(await publicProfile(slug)).toBeNull();
    expect(await sql("select 1 from profiles where user_id = $1", [user.id])).toEqual([]);
    expect(await sql("select on_profile, why from challenges where id = $1", [id])).toEqual([{ on_profile: false, why: "" }]);
  });
});
