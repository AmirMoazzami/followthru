import { describe, expect, it } from "vitest";
import { deleteAccount } from "@/lib/server/account";
import { addAffirmation } from "@/lib/server/affirmations";
import { createDemoUser, createSession } from "@/lib/server/auth";
import { createChallenge } from "@/lib/server/challenges";
import { getDaySettings } from "@/lib/server/day-settings";
import { sql } from "@/lib/server/db";
import { logSlip, startFocus } from "@/lib/server/focus";
import { createJournalEntry } from "@/lib/server/journal";
import { remember } from "@/lib/server/memories";
import { updateProfile } from "@/lib/server/profile";
import { createTodo, createTodoSchema } from "@/lib/server/todos";

const ok = { confirm: "DELETE" as const };
async function person() {
  const user = await createDemoUser("UTC");
  await createSession(user.id, "app", { platform: "web" });
  await createJournalEntry(user, { body: "Private day", mood: null });
  await addAffirmation(user.id, { body: "I am calm.", dailyGoal: 0 });
  await remember(user, "note", "The garage code is 4412");
  await getDaySettings(user.id);
  await updateProfile(user.id, { name: "Private name", public: true });
  await startFocus(user, { title: "Private work", minutes: 25 });
  await logSlip(user, { what: "Private habit", minutes: 5 });
  await createTodo(user, createTodoSchema.parse({ title: "Private errand" }));
  const { challenge } = await createChallenge(user, {
    title: "Private goal", why: "Private reason", category: "fitness", coachCheckIn: false, coachDueMinutes: 1260, days: 5, startOption: "tomorrow",
    tasks: [{ title: "Private task", dueMinutes: 600, daysMask: 127, remindMinutes: 30 }],
    stakeCents: 10_000, latePenaltyPct: 5, lifelines: 1, charityId: "american-cancer-society", timezone: "UTC", source: "phone",
  });
  return { user, goal: challenge.id };
}
const paid = (goal: string, status: string, payment: string) =>
  sql("update challenges set payment_mode = 'stripe', stripe_payment_intent_id = 'pi_test_' || id, status = $2, payment_status = $3 where id = $1", [goal, status, payment]);

/** Every table with a user_id, so a new one can't be forgotten. */
async function traces(userId: string) {
  const tables = await sql<{ t: string }>("select table_name as t from information_schema.columns where column_name = 'user_id' and table_schema = 'public'");
  const found: string[] = [];
  for (const { t } of tables) if ((await sql(`select 1 from ${t} where user_id = $1 limit 1`, [userId])).length > 0) found.push(t);
  return found.sort();
}

describe("deleting an account", () => {
  it("leaves nothing behind when no real money moved", async () => {
    const { user } = await person();
    expect((await traces(user.id)).length).toBeGreaterThan(4);
    await deleteAccount(user, ok);
    expect(await traces(user.id)).toEqual([]);
    expect(await sql("select 1 from users where id = $1", [user.id])).toEqual([]);
  });

  it("keeps payment records without anything personal", async () => {
    const { user, goal } = await person();
    await paid(goal, "failed", "forfeited");
    await sql("insert into ledger (id, challenge_id, user_id, kind, amount_cents, charity_cents, platform_cents, charity_id, note) values ($1, $2, $3, 'forfeit', 10000, 7000, 3000, 'american-cancer-society', 'Missed: Private task')", [`led_${goal}`, goal, user.id]);
    await deleteAccount(user, ok);
    expect(await traces(user.id)).toEqual(["challenges", "ledger"]);
    const [kept] = await sql<{ all: string }>(
      `select concat_ws(' ', row_to_json(u), row_to_json(c), (select json_agg(t) from tasks t where t.challenge_id = c.id), (select json_agg(l) from ledger l where l.user_id = u.id)) as all
         from users u join challenges c on c.user_id = u.id where u.id = $1`,
      [user.id],
    );
    expect(kept.all).toContain('"charity_cents":7000');
    expect(kept.all).not.toMatch(/private/i);
    expect(kept.all).not.toContain(user.email);
  });

  it("waits for deposits and refunds", async () => {
    const { user, goal } = await person();
    await paid(goal, "active", "paid");
    await sql("update challenges set activated_at = now(), start_date = current_date + 1 where id = $1", [goal]);
    await expect(deleteAccount(user, ok)).rejects.toMatchObject({ status: 409 });
    await paid(goal, "completed", "refund_pending");
    await expect(deleteAccount(user, ok)).rejects.toMatchObject({ status: 409 });
    expect(await sql("select 1 from users where id = $1", [user.id])).toHaveLength(1);
  });
});
