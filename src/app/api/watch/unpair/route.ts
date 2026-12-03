import { requireAuth } from "@/lib/server/auth";
import { sql } from "@/lib/server/db";
import { route } from "@/lib/server/http";

export const POST = route(async (request) => {
  const auth = await requireAuth(request, { allowWatch: true });
  if (auth.kind === "watch") await sql("delete from sessions where id = $1", [auth.sessionId]);
  return Response.json({ ok: true });
});
