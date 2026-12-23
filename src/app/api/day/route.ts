import { requireAuth } from "@/lib/server/auth";
import { dayView } from "@/lib/server/day";
import { daySettingsSchema, updateDaySettings } from "@/lib/server/day-settings";
import { readJson, route } from "@/lib/server/http";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json(await dayView(user));
});

export const PATCH = route(async (request) => {
  const { user } = await requireAuth(request);
  await updateDaySettings(user.id, await readJson(request, daySettingsSchema));
  return Response.json(await dayView(user));
});
