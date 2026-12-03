import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { DateTime } from "luxon";
import {
  CHARITIES,
  PLATFORM_FEE_PERCENT,
  TEMPLATES,
  WATCH_DURATIONS,
  WATCH_STAKES_CENTS,
} from "@/lib/catalog";
import { formatMinutes, formatMoney } from "@/lib/format";
import type { ChallengeView } from "@/lib/types";
import { createSession, type User } from "./auth";
import { activateChallenge, buildView, createFromTemplate, loadBundle, paymentModeFor } from "./challenges";
import { iso, sql } from "./db";
import { HttpError } from "./http";
import { newId, sha256, sixDigitCode } from "./ids";
import { notify } from "./notify";
import { chargeSavedCard } from "./stripe";

const PAIRING_MINUTES = 10;

export async function startPairing(platform: "watchos" | "wearos", deviceName: string) {
  const id = newId("pr");
  const pollSecret = randomBytes(24).toString("base64url");
  let code = sixDigitCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const clash = await sql(
      "select 1 from watch_pairings where code = $1 and status = 'pending' and expires_at > now() limit 1",
      [code],
    );
    if (clash.length === 0) break;
    code = sixDigitCode();
  }
  const rows = await sql<{ expires_at: unknown }>(
    `insert into watch_pairings (id, code, poll_secret_hash, platform, device_name, expires_at)
     values ($1, $2, $3, $4, $5, now() + make_interval(mins => $6::int)) returning expires_at`,
    [id, code, sha256(pollSecret), platform, deviceName, PAIRING_MINUTES],
  );
  return { pairingId: id, code, pollSecret, expiresAt: iso(rows[0].expires_at)!, pollIntervalSeconds: 3 };
}

export async function confirmPairing(userId: string, code: string) {
  const rows = await sql<{ platform: string; device_name: string }>(
    `update watch_pairings set user_id = $2, status = 'confirmed'
      where id = (
        select id from watch_pairings
         where code = $1 and status = 'pending' and expires_at > now()
         order by created_at desc limit 1)
      returning platform, device_name`,
    [code, userId],
  );
  if (rows.length === 0) {
    throw new HttpError(404, "That code didn't match. Check the code on your watch and try again.");
  }
  return { platform: rows[0].platform, deviceName: rows[0].device_name };
}

function sameHash(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function pollPairing(pairingId: string, pollSecret: string) {
  const rows = await sql<{ poll_secret_hash: string; status: string; expires_at: unknown }>(
    "select poll_secret_hash, status, expires_at from watch_pairings where id = $1",
    [pairingId],
  );
  const pairing = rows[0];
  if (!pairing || !sameHash(pairing.poll_secret_hash, sha256(pollSecret))) {
    throw new HttpError(404, "Pairing not found. Start again on your watch.");
  }
  const expired = new Date(iso(pairing.expires_at)!).getTime() < Date.now();
  if (pairing.status === "pending") {
    if (expired) throw new HttpError(410, "This code expired. Start again on your watch.", { status: "expired" });
    return { status: "pending" as const };
  }
  const claimed = await sql<{ user_id: string; platform: string; device_name: string }>(
    "update watch_pairings set status = 'claimed' where id = $1 and status = 'confirmed' returning user_id, platform, device_name",
    [pairingId],
  );
  if (claimed.length === 0) {
    throw new HttpError(410, "This code was already used. Start again on your watch.", { status: "expired" });
  }
  const { user_id: userId, platform, device_name: deviceName } = claimed[0];
  const label = deviceName || (platform === "watchos" ? "Apple Watch" : "Wear OS watch");
  const session = await createSession(userId, "watch", { label, platform });
  const [user] = await sql<{ name: string }>("select name from users where id = $1", [userId]);
  return { status: "confirmed" as const, token: session.token, user: { name: user?.name ?? "" } };
}

export async function listWatches(userId: string) {
  const rows = await sql(
    `select id, label, platform, created_at, last_used_at from sessions
      where user_id = $1 and kind = 'watch' and expires_at > now() order by created_at desc`,
    [userId],
  );
  return rows.map((r) => ({
    id: String(r.id),
    label: String(r.label),
    platform: String(r.platform),
    pairedAt: iso(r.created_at)!,
    lastSeenAt: iso(r.last_used_at),
  }));
}

export async function revokeWatch(userId: string, sessionId: string) {
  await sql("delete from sessions where id = $1 and user_id = $2 and kind = 'watch'", [sessionId, userId]);
}

function urgency(a: ChallengeView, b: ChallengeView) {
  if (a.status !== b.status) return a.status === "active" ? -1 : 1;
  return (a.nextDeadline?.dueAt ?? "~").localeCompare(b.nextDeadline?.dueAt ?? "~");
}

export function watchToday(user: User, views: ChallengeView[], realNow = new Date()) {
  return {
    serverTime: realNow.toISOString(),
    user: { name: user.name.split(/\s+/)[0] || user.name },
    challenges: views
      .filter((v) => v.status === "active" || v.status === "pending_payment")
      .sort(urgency)
      .map((v) => ({
        id: v.id,
        title: v.title,
        status: v.status,
        demo: v.demo,
        dayNumber: v.status === "active" ? v.dayNumber : 0,
        totalDays: v.days,
        currency: v.currency,
        stakeCents: v.stakeCents,
        atStakeCents: v.atStakeCents,
        forfeitedCents: v.forfeitedCents,
        charityName: v.charity.name,
        lifelinesLeft: v.lifelinesLeft,
        streak: v.streak,
        tasks: (v.today?.tasks ?? []).map((t) => ({
          id: t.id,
          kind: t.kind,
          title: t.title,
          dueAt: t.dueAt,
          dueLabel: t.dueLabel,
          status: t.status,
          penaltyCents: t.penaltyCents,
          canCheckIn: t.canCheckIn,
        })),
        nextDeadline: v.nextDeadline,
      })),
  };
}

export function watchOptions(user: User) {
  const mode = paymentModeFor(user);
  return {
    templates: TEMPLATES.map((t) => ({
      id: t.id,
      title: t.title,
      tasks: t.tasks.map((task) => ({ title: task.title, dueLabel: formatMinutes(task.dueMinutes) })),
    })),
    durations: WATCH_DURATIONS,
    stakesCents: WATCH_STAKES_CENTS,
    charities: CHARITIES.map(({ id, name, cause }) => ({ id, name, cause })),
    currency: "usd",
    platformFeePercent: PLATFORM_FEE_PERCENT,
    paymentMode: mode === "demo" ? "demo" : user.stripePaymentMethodId ? "saved_card" : "phone",
  };
}

export function relativeDeadline(dueAt: string, zone: string, now = new Date()): string {
  const due = DateTime.fromISO(dueAt).setZone(zone);
  const today = DateTime.fromJSDate(now).setZone(zone).startOf("day");
  const days = Math.round(due.startOf("day").diff(today, "days").days);
  const day = days === 0 ? "today" : days === 1 ? "tomorrow" : due.toFormat("cccc");
  return `${day} ${due.toFormat("h:mm a")}`;
}

export async function quickBet(
  user: User,
  input: { templateId: string; days: number; stakeCents: number; charityId: string; startTomorrow: boolean },
) {
  const bundle = await createFromTemplate(user, input);
  const c = bundle.challenge;
  const activatedMessage = async () => {
    const fresh = await loadBundle(c.id);
    const next = fresh ? buildView(fresh).nextDeadline : null;
    return next
      ? `You're on the hook. First deadline: ${relativeDeadline(next.dueAt, c.timezone)}.`
      : "You're on the hook. Your bet starts now.";
  };
  if (c.paymentMode === "demo") {
    await activateChallenge(c.id, { status: "demo" });
    return { status: "active" as const, challengeId: c.id, message: await activatedMessage() };
  }
  const charge = await chargeSavedCard(user, c);
  if (charge.ok) {
    await activateChallenge(c.id, { status: "paid", intentId: charge.intent.id });
    return { status: "active" as const, challengeId: c.id, message: await activatedMessage() };
  }
  await notify({
    userId: user.id,
    challengeId: c.id,
    kind: "payment_needed",
    title: `Finish your ${formatMoney(c.stakeCents)} stake`,
    body: `Open FollowThru on your phone to pay and start "${c.title}".`,
  });
  return {
    status: "needs_phone" as const,
    challengeId: c.id,
    message: `Open FollowThru on your phone to pay your ${formatMoney(c.stakeCents)} stake.`,
  };
}
