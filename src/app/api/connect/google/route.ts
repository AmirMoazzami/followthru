import { requireAuth } from "@/lib/server/auth";
import { calendarConnection, disconnectGoogle, startGoogleConnect } from "@/lib/server/google-calendar";
import { requestOrigin, route } from "@/lib/server/http";

export const GET = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json(await calendarConnection(user.id));
});

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  return Response.json({ url: await startGoogleConnect(user.id, requestOrigin(request)) });
});

export const DELETE = route(async (request) => {
  const { user } = await requireAuth(request);
  await disconnectGoogle(user.id);
  return Response.json(await calendarConnection(user.id));
});
