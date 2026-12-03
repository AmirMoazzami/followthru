import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { buildView, checkInTask, loadLiveBundles } from "@/lib/server/challenges";
import { readJson, route } from "@/lib/server/http";
import { idParam } from "@/lib/server/schemas";
import { watchToday } from "@/lib/server/watch";

const schema = z.object({ challengeId: idParam, taskId: idParam });

export const POST = route(async (request) => {
  const { user } = await requireAuth(request, { allowWatch: true });
  const body = await readJson(request, schema);
  const result = await checkInTask(user.id, body.challengeId, body.taskId, { note: "Checked in from watch" });
  const now = new Date();
  const bundles = await loadLiveBundles(user.id, now);
  return Response.json({ result, today: watchToday(user, bundles.map((b) => buildView(b, now)), now) });
});
