import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { iso, sql } from "@/lib/server/db";
import { readJson, route } from "@/lib/server/http";
import type { NotificationView } from "@/lib/types";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  const rows = await sql(
    "select * from notifications where user_id = $1 order by created_at desc, id desc limit 60",
    [user.id],
  );
  const notifications: NotificationView[] = rows.map((r) => ({
    id: String(r.id),
    kind: String(r.kind),
    title: String(r.title),
    body: String(r.body),
    challengeId: (r.challenge_id as string | null) ?? null,
    read: r.read_at != null,
    createdAt: iso(r.created_at)!,
  }));
  return Response.json({ notifications, unread: notifications.filter((n) => !n.read).length });
});

const readSchema = z.object({ ids: z.array(z.string().max(64)).max(100).optional() });

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  const body = await readJson(request, readSchema);
  if (body.ids?.length) {
    await sql("update notifications set read_at = now() where user_id = $1 and id = any($2::text[]) and read_at is null", [
      user.id,
      body.ids,
    ]);
  } else {
    await sql("update notifications set read_at = now() where user_id = $1 and read_at is null", [user.id]);
  }
  return Response.json({ ok: true });
});
