import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";
import { HttpError, readJson, route } from "@/lib/server/http";
import { pushConfigured, validPushToken } from "@/lib/server/push";

const schema = z.object({
  token: z.string().min(20).max(4096),
  platform: z.enum(["ios", "android"]),
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  const body = await readJson(request, schema);
  if (!validPushToken(body.platform, body.token)) throw new HttpError(400, "That doesn't look like a push token.");
  await sql(
    `insert into push_tokens (token, user_id, platform) values ($1, $2, $3)
     on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform`,
    [body.token, user.id, body.platform],
  );
  const [{ count }] = await sql<{ count: number }>(
    "select count(*)::int as count from push_tokens where user_id = $1",
    [user.id],
  );
  if (count > 10) {
    await sql(
      `delete from push_tokens where user_id = $1 and token not in (
         select token from push_tokens where user_id = $1 order by created_at desc limit 10)`,
      [user.id],
    );
  }
  return Response.json({ ok: true, delivery: pushConfigured() });
});
