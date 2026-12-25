import "server-only";
import { z } from "zod";
import type { User } from "./auth";
import { loadLiveBundles, quitChallenge } from "./challenges";
import { passwordDeletion } from "./cognito";
import { stripeLive } from "./config";
import { sql, transaction } from "./db";
import { disconnectGoogle } from "./google-calendar";
import { HttpError } from "./http";
import { rateLimit } from "./rate-limit";
import { stripe } from "./stripe";

export const deleteAccountSchema = z.object({
  confirm: z.literal("DELETE", { error: "Type DELETE to confirm." }),
  /** For accounts that sign in with a password. */
  password: z.string().max(256).optional(),
});

/** Everything personal, by table. Goals go too, unless real money moved. */
const PERSONAL = [
  "sessions", "notifications", "push_tokens", "coach_messages", "watch_pairings", "todos", "journal_entries", "day_settings",
  "day_starts", "memories", "talk_undo", "connections", "oauth_states", "day_rebuilds", "check_ins_sent", "affirmations", "slips",
  "pitfalls", "focus_sessions", "profiles",
];

/**
 * Deletes an account and everything in it. Records of real payments have to stay for the books and
 * for what is owed to charities, so those are kept without a name, an email or the words of a goal.
 */
export async function deleteAccount(user: User, input: z.infer<typeof deleteAccountSchema>): Promise<void> {
  await rateLimit(`delete-account:${user.id}`, 10, 3600);
  // Brings every goal up to date first, so one that just ended doesn't stand in the way.
  const live = (await loadLiveBundles(user.id)).map((b) => b.challenge);
  if (live.some((c) => c.status === "active" && c.paymentMode === "stripe")) {
    throw new HttpError(409, "You still have a deposit on an active goal. Finish it first, or quit it if it's flexible.");
  }
  const [refund] = await sql("select 1 from challenges where user_id = $1 and payment_status in ('refund_pending', 'refund_failed') limit 1", [user.id]);
  if (refund) throw new HttpError(409, "Your refund is still on its way. Try again once it has arrived.");

  const removeSignIn = user.hasPassword ? await passwordDeletion(user.email, input.password ?? "") : null;

  for (const c of live) if (c.status === "pending_payment") await quitChallenge(user.id, c.id);
  await disconnectGoogle(user.id);
  const { customer, kept } = await transaction(async (q) => {
    const [row] = await q<{ stripe_customer_id: string | null }>("select stripe_customer_id from users where id = $1 for update", [user.id]);
    await q("delete from challenges where user_id = $1 and stripe_payment_intent_id is null", [user.id]);
    const [{ paid }] = await q<{ paid: number }>("select count(*)::int as paid from challenges where user_id = $1", [user.id]);
    if (paid === 0) {
      await q("delete from users where id = $1", [user.id]);
      return { customer: row?.stripe_customer_id, kept: false };
    }
    for (const table of PERSONAL) await q(`delete from ${table} where user_id = $1`, [user.id]);
    await q("update challenges set title = 'Deleted', why = '', category = 'other', calendar_token = null, on_profile = false where user_id = $1", [user.id]);
    await q("update tasks set title = 'Deleted' where challenge_id in (select id from challenges where user_id = $1)", [user.id]);
    await q("update task_days set note = null where challenge_id in (select id from challenges where user_id = $1)", [user.id]);
    await q("update ledger set note = '' where user_id = $1", [user.id]);
    await q(
      `update users set email = id || '@deleted.invalid', name = 'Deleted account', avatar_url = null, provider = 'deleted', timezone = 'UTC',
              google_sub = null, cognito_sub = null, stripe_customer_id = null, stripe_payment_method_id = null,
              ai_choice = null, ai_choice_at = null where id = $1`,
      [user.id],
    );
    return { customer: row?.stripe_customer_id, kept: true };
  });

  // The account is gone from here on, so a hiccup elsewhere is for us to follow up, not the user.
  const after = [removeSignIn?.(), customer && user.stripeLive === stripeLive() ? stripe().customers.del(customer) : undefined];
  for (const result of await Promise.allSettled(after)) {
    if (result.status === "rejected") console.error(`[account] ${user.id} deleted${kept ? ", payments kept" : ""}, but a cleanup step failed`);
  }
}
