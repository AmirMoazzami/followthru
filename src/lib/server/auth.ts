import "server-only";
import { IANAZone } from "luxon";
import { aiState } from "./ai-choice";
import { serverConfig, stripeEnabled } from "./config";
import { iso, sql, transaction } from "./db";
import { HttpError, isHttps } from "./http";
import { newId, newToken, sha256 } from "./ids";
import { hasSavedCard } from "./stripe";
import type { UserView } from "@/lib/types";

export const SESSION_COOKIE = "ft_session";
const APP_SESSION_DAYS = 60;
const WATCH_SESSION_DAYS = 180;

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  provider: "email" | "google" | "demo";
  /** Can sign in with a password, whatever they used first. */
  hasPassword: boolean;
  stripeCustomerId: string | null;
  stripePaymentMethodId: string | null;
  /** Whether those two belong to live mode. Test and live don't share them. */
  stripeLive: boolean | null;
  timezone: string;
  createdAt: string;
  aiChoice: string | null;
}

export interface AuthContext {
  user: User;
  sessionId: string;
  kind: "app" | "watch";
  via: "cookie" | "bearer";
}

type UserRow = {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
  provider: string;
  cognito_sub?: string | null;
  stripe_customer_id: string | null;
  stripe_live: boolean | null;
  stripe_payment_method_id: string | null;
  timezone: string;
  created_at: unknown;
  ai_choice: string | null;
};

export function mapUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarUrl: row.avatar_url,
    provider: row.provider === "demo" || row.provider === "email" ? row.provider : "google",
    hasPassword: Boolean(row.cognito_sub),
    stripeCustomerId: row.stripe_customer_id,
    stripePaymentMethodId: row.stripe_payment_method_id,
    stripeLive: row.stripe_live,
    timezone: row.timezone,
    createdAt: iso(row.created_at) ?? new Date().toISOString(),
    aiChoice: row.ai_choice,
  };
}

export function userView(user: User): UserView {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatarUrl: user.avatarUrl,
    provider: user.provider,
    hasPassword: user.hasPassword,
    timezone: user.timezone,
    paymentsLive: user.provider !== "demo" && stripeEnabled(),
    hasSavedCard: hasSavedCard(user),
    isAdmin: user.provider !== "demo" && serverConfig.adminEmails().includes(user.email.toLowerCase()),
    ai: aiState(user.aiChoice),
  };
}

export function safeTimezone(value: unknown): string {
  return typeof value === "string" && value.length < 64 && IANAZone.isValidZone(value) ? value : "UTC";
}

export async function createSession(
  userId: string,
  kind: "app" | "watch",
  opts: { label?: string; platform?: string } = {},
): Promise<{ id: string; token: string; maxAgeSeconds: number }> {
  const token = newToken(kind === "watch" ? "ftw" : "fta");
  const id = newId("ses");
  const days = kind === "watch" ? WATCH_SESSION_DAYS : APP_SESSION_DAYS;
  await sql(
    `insert into sessions (id, token_hash, user_id, kind, label, platform, expires_at)
     values ($1, $2, $3, $4, $5, $6, now() + make_interval(days => $7::int))`,
    [id, sha256(token), userId, kind, opts.label ?? "", opts.platform ?? "", days],
  );
  return { id, token, maxAgeSeconds: days * 86_400 };
}

export function sessionCookie(request: Request, token: string, maxAgeSeconds: number): string {
  const secure = isHttps(request) ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export function clearSessionCookie(request: Request): string {
  const secure = isHttps(request) ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function readToken(request: Request): { token: string; via: AuthContext["via"] } | null {
  const authorization = request.headers.get("authorization");
  if (authorization?.toLowerCase().startsWith("bearer ")) {
    return { token: authorization.slice(7).trim(), via: "bearer" };
  }
  const cookie = readCookie(request, SESSION_COOKIE);
  return cookie ? { token: cookie, via: "cookie" } : null;
}

export async function getAuth(request: Request): Promise<AuthContext | null> {
  const found = readToken(request);
  if (!found || found.token.length < 20 || found.token.length > 200) return null;
  const rows = await sql<UserRow & { session_id: string; session_kind: string; last_used_at: unknown }>(
    `select s.id as session_id, s.kind as session_kind, s.last_used_at, u.*
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(found.token)],
  );
  const row = rows[0];
  if (!row) return null;
  const lastUsed = row.last_used_at ? new Date(iso(row.last_used_at)!).getTime() : 0;
  if (Date.now() - lastUsed > 10 * 60_000) {
    await sql("update sessions set last_used_at = now() where id = $1", [row.session_id]);
  }
  return {
    user: mapUser(row),
    sessionId: row.session_id,
    kind: row.session_kind === "watch" ? "watch" : "app",
    via: found.via,
  };
}

/**
 * Cookie sessions are SameSite=Lax; on top of that, browsers tell us whether a
 * state-changing request came from our own pages.
 */
export function assertSameSite(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site) {
    if (site === "same-origin" || site === "none") return;
    throw new HttpError(403, "Blocked a cross-site request.");
  }
  const origin = request.headers.get("origin");
  if (!origin) return;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    if (new URL(origin).host === host) return;
  } catch {
    // fall through
  }
  throw new HttpError(403, "Blocked a cross-site request.");
}

export async function requireAuth(request: Request, opts: { allowWatch?: boolean } = {}): Promise<AuthContext> {
  const auth = await getAuth(request);
  if (!auth) throw new HttpError(401, "Please sign in.");
  if (auth.kind === "watch" && !opts.allowWatch) {
    throw new HttpError(403, "Open the FollowThru phone app to do this.");
  }
  if (auth.via === "cookie" && request.method !== "GET" && request.method !== "HEAD") {
    assertSameSite(request);
  }
  return auth;
}

export interface SignInProfile {
  sub: string;
  /** Must already be verified by the provider: it is what links the two ways of signing in. */
  email: string;
  name: string;
  picture: string | null;
}

/** One person, one account: the same verified email is the same user, by Google or by email and password. */
export async function upsertUser(provider: "google" | "email", profile: SignInProfile, timezone: string): Promise<User> {
  const subColumn = provider === "google" ? "google_sub" : "cognito_sub";
  return transaction(async (q) => {
    await q("select pg_advisory_xact_lock(hashtext($1))", [profile.email]);
    const [found] = await q<UserRow>(
      `select * from users where provider <> 'demo' and (${subColumn} = $1 or email = $2)
        order by (${subColumn} = $1) desc nulls last, created_at limit 1`,
      [profile.sub, profile.email],
    );
    const [row] = found
      ? await q<UserRow>(
          `update users set ${subColumn} = $2, name = coalesce(nullif(name, ''), $3), avatar_url = coalesce($4, avatar_url)
            where id = $1 returning *`,
          [found.id, profile.sub, profile.name, profile.picture],
        )
      : await q<UserRow>(
          `insert into users (id, email, name, avatar_url, provider, ${subColumn}, timezone)
           values ($1, $2, $3, $4, $5, $6, $7) returning *`,
          [newId("usr"), profile.email, profile.name, profile.picture, provider, profile.sub, timezone],
        );
    return mapUser(row);
  });
}

export async function createDemoUser(timezone: string): Promise<User> {
  const id = newId("usr");
  const rows = await sql<UserRow>(
    `insert into users (id, email, name, provider, timezone)
     values ($1, $2, $3, 'demo', $4) returning *`,
    [id, `${id.slice(4, 14).toLowerCase()}@demo.followthru.invalid`, "Demo player", timezone],
  );
  return mapUser(rows[0]);
}
