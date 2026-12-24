import { requireAuth } from "@/lib/server/auth";
import { readJson, route } from "@/lib/server/http";
import { profilePatch, profileView, updateProfile } from "@/lib/server/profile";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json(await profileView(user.id));
});

export const PATCH = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json(await updateProfile(user.id, await readJson(request, profilePatch)));
});
