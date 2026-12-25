import "server-only";
import { loadBundle, processRefund, syncBundle } from "./challenges";
import { sendCheckIns } from "./check-ins";
import { lookAfterEveryone } from "./day";
import { stripeEnabled, stripeLive } from "./config";
import { sql } from "./db";
import { settleBeforeDiscarding } from "./deposits";

/** Periodic job: enforce deadlines for everyone, send reminders, retry refunds, tidy up. */
export async function runTick(now = new Date()) {
  const active = await sql<{ id: string }>(
    "select id from challenges where status = 'active' order by activated_at limit 2000",
  );
  let evaluated = 0;
  let reminders = 0;
  for (const { id } of active) {
    try {
      const bundle = await loadBundle(id);
      if (!bundle) continue;
      await syncBundle(bundle, now);
      evaluated += 1;
    } catch (error) {
      console.error(`[tick] ${id} failed: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }
  let daysRebuilt = 0;
  try {
    daysRebuilt = await lookAfterEveryone(now);
  } catch (error) {
    console.error(`[tick] days failed: ${error instanceof Error ? error.message : "unknown"}`);
  }
  // After the days are rebuilt, so nobody is asked about a time that just moved.
  try {
    reminders = await sendCheckIns(now);
  } catch (error) {
    console.error(`[tick] check-ins failed: ${error instanceof Error ? error.message : "unknown"}`);
  }
  const pendingRefunds = await sql<{ id: string }>(
    "select id from challenges where payment_status = 'refund_pending' limit 100",
  );
  for (const { id } of pendingRefunds) await processRefund(id);

  await sql("delete from watch_pairings where expires_at < now() - interval '1 day'");
  await sql("delete from rate_limits where window_start < now() - interval '2 days'");
  await sql("delete from oauth_states where expires_at < now()");
  await sql("delete from talk_undo where created_at < now() - interval '1 day'");
  await sql("delete from sessions where expires_at < now()");
  await sql("delete from reminders_sent where created_at < now() - interval '3 days'");
  await sql("delete from check_ins_sent where sent_at < now() - interval '3 days'");
  await sql("delete from goal_snoozes where until_at < now() - interval '1 day'");
  await sql("delete from day_rebuilds where created_at < now() - interval '7 days'");
  await sql("delete from affirmation_batches where local_date < now() - interval '40 days'");
  const unpaid = await sql<{ id: string; intent: string }>(
    `select id, stripe_payment_intent_id as intent from challenges
      where status = 'pending_payment' and created_at < now() - interval '3 days' and stripe_payment_intent_id is not null
        and payment_live = $1 limit 100`,
    [stripeLive()],
  );
  for (const { id, intent } of stripeEnabled() ? unpaid : []) {
    try {
      await settleBeforeDiscarding(intent);
    } catch (error) {
      console.error(`[tick] payment for ${id} not checked: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }
  await sql(
    `update challenges set status = 'cancelled', ended_at = now(), end_reason = 'abandoned'
      where status = 'pending_payment' and created_at < now() - interval '3 days'`,
  );
  return { evaluated, reminders, daysRebuilt, refundsRetried: pendingRefunds.length };
}
