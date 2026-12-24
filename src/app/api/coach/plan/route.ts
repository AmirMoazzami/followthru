import { z } from "zod";
import { CATEGORIES } from "@/lib/catalog";
import { requireAuth } from "@/lib/server/auth";
import { suggestPlan } from "@/lib/server/coach";
import { readJson, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";

const schema = z.object({
  goal: z.string().trim().min(3, "Describe your goal first").max(80),
  why: z.string().trim().max(300).default(""),
  category: z.enum(CATEGORIES.map((c) => c.id) as [string, ...string[]]).default("other"),
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  await rateLimit(`plan:${user.id}`, 20, 3600);
  const body = await readJson(request, schema);
  return Response.json(await suggestPlan(user.id, body));
});
