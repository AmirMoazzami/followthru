import "server-only";
import { formatMoney } from "@/lib/format";
import { buildView, loadBundle, processRefund, syncBundle } from "./challenges";
import { lookAfterEveryone } from "./day";
import { sql } from "./db";
import { sendPushToUser } from "./push";
import { sendTodoReminders } from "./todos";

async function sendDueReminders(challengeId: string, now: Date): Promise<number> {
  const bundle = await loadBundle(challengeId);
  if (!bundle || bundle.challenge.status !== "active") return 0;
  const [{ count }] = await sql<{ count: number }>("select count(*)::int as count from push_tokens where user_id = $1", [
    bundle.challenge.userId,
  ]);
  if (count === 0) return 0;
  const view = buildView(bundle, now);
  if (!view.today) return 0;
  let sent = 0;
  for (const task of view.today.tasks) {
    if (task.status !== "upcoming") continue;
    const lead = bundle.tasks.find((t) => t.id === task.id)?.remindMinutes ?? 0;
    if (lead <= 0) continue;
    const msUntil = Date.parse(task.dueAt) - Date.parse(view.effectiveNow);
    if (msUntil <= 0 || msUntil > lead * 60_000) continue;
    const inserted = await sql(
      "insert into reminders_sent (task_id, local_date) values ($1, $2) on conflict do nothing returning task_id",
      [task.id, view.today.date],
    );
    if (inserted.length === 0) continue;
    await sendPushToUser(bundle.challenge.userId, {
      title: task.kind === "coach" ? "Coach check-in due soon" : `${task.title}: due ${task.dueLabel}`,
      body: `${formatMoney(view.atStakeCents)} of your deposit is at risk. Check in on time.`,
      data: { kind: "reminder", challengeId: view.id },
    });
    sent += 1;
  }
  return sent;
}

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
      reminders += await sendDueReminders(id, now);
    } catch (error) {
      console.error(`[tick] ${id} failed: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }
  try {
    reminders += await sendTodoReminders(now);
  } catch (error) {
    console.error(`[tick] to-do reminders failed: ${error instanceof Error ? error.message : "unknown"}`);
  }
  let daysRebuilt = 0;
  try {
    daysRebuilt = await lookAfterEveryone(now);
  } catch (error) {
    console.error(`[tick] days failed: ${error instanceof Error ? error.message : "unknown"}`);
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
  await sql(
    `update challenges set status = 'cancelled', ended_at = now(), end_reason = 'abandoned'
      where status = 'pending_payment' and created_at < now() - interval '3 days'`,
  );
  return { evaluated, reminders, daysRebuilt, refundsRetried: pendingRefunds.length };
}
