import { getAuth } from "@/lib/server/auth";
import { finishGoogleConnect } from "@/lib/server/google-calendar";
import { HttpError, requestOrigin, route } from "@/lib/server/http";

const go = (location: string) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store" } });
const settings = (message: string) => go(`/settings?calendar=${encodeURIComponent(message)}`);

/** Google sends the browser back here. The phone app opened a separate browser that isn't signed in, so it finishes in the app. */
export const GET = route(async (request) => {
  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  const state = params.get("state");
  if (!code || !state) return settings("Google Calendar wasn't connected.");
  const auth = await getAuth(request);
  if (!auth) return go(`com.advizion.followthru://connect?${new URLSearchParams({ code, state })}`);
  try {
    await finishGoogleConnect(auth.user.id, requestOrigin(request), state, code);
    return settings("connected");
  } catch (error) {
    if (error instanceof HttpError) return settings(error.message);
    throw error;
  }
});
