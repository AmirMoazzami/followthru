import { z } from "zod";
import { assertSameSite, clearSessionCookie, getAuth } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";
import { readJson, route } from "@/lib/server/http";

const schema = z.object({ pushToken: z.string().max(4096).optional() });

export const POST = route(async (request) => {
  assertSameSite(request);
  const auth = await getAuth(request);
  const body = await readJson(request, schema);
  if (auth) {
    if (body.pushToken) {
      await sql("delete from push_tokens where token = $1 and user_id = $2", [body.pushToken, auth.user.id]);
    }
    await sql("delete from sessions where id = $1", [auth.sessionId]);
  }
  return Response.json({ ok: true }, { headers: { "set-cookie": clearSessionCookie(request) } });
});
