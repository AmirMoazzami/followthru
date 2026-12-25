import "server-only";
import { sql } from "./db";
import { HttpError } from "./http";
import { sha256 } from "./ids";

export async function rateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  message = "Too many requests. Please slow down and try again shortly.",
  /** How much of the limit this one uses. */
  cost = 1,
): Promise<void> {
  const rows = await sql<{ count: number }>(
    `insert into rate_limits (key, window_start, count) values ($1, now(), $3::int)
     on conflict (key) do update set
       count = case when rate_limits.window_start < now() - make_interval(secs => $2::int) then $3::int else rate_limits.count + $3::int end,
       window_start = case when rate_limits.window_start < now() - make_interval(secs => $2::int) then now() else rate_limits.window_start end
     returning count`,
    [sha256(key).slice(0, 40), windowSeconds, cost],
  );
  if ((rows[0]?.count ?? 0) > limit) throw new HttpError(429, message);
}
