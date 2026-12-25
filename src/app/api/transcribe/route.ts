import { requireAuth } from "@/lib/server/auth";
import { BYTES_PER_SECOND } from "@/lib/audio";
import { HttpError, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";
import { MAX_AUDIO_SECONDS, speechLanguage, transcribe } from "@/lib/server/transcribe";

/** Each second costs money at Amazon Transcribe, so a day has an end. Three hours is far more than anyone journals. */
const SECONDS_A_DAY = 3 * 3600;

/** Body: raw 16 kHz mono 16-bit audio. The app sends a long recording in parts, while it is still going on. */
export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_AUDIO_SECONDS * BYTES_PER_SECOND) {
    throw new HttpError(413, "That's over 5 minutes. Record it in parts.");
  }
  const pcm = new Uint8Array(await request.arrayBuffer());
  if (pcm.length < BYTES_PER_SECOND / 4) throw new HttpError(400, "That was too short to hear. Hold on a moment longer.");
  const seconds = Math.max(5, Math.ceil(pcm.length / BYTES_PER_SECOND));
  await rateLimit(`speech-seconds:${user.id}`, SECONDS_A_DAY, 86_400, "You've talked for three hours today, which is the most in one day. Type the rest, or go on tomorrow.", seconds);
  return Response.json({ text: await transcribe(pcm, speechLanguage(new URL(request.url).searchParams.get("lang"))) });
});
