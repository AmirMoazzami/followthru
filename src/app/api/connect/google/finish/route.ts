import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { calendarConnection, finishGoogleConnect } from "@/lib/server/google-calendar";
import { readJson, requestOrigin, route } from "@/lib/server/http";

const schema = z.object({ code: z.string().min(1).max(2000), state: z.string().min(1).max(200) });

export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  const { code, state } = await readJson(request, schema);
  await finishGoogleConnect(user.id, requestOrigin(request), state, code);
  return Response.json(await calendarConnection(user.id));
});
