import { requireAuth } from "@/lib/server/auth";
import { BYTES_PER_SECOND } from "@/lib/audio";
import { HttpError, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";
import { MAX_AUDIO_SECONDS, speechLanguage, transcribe } from "@/lib/server/transcribe";

/** Body: raw 16 kHz mono 16-bit audio. */
export const POST = route(async (request) => {
  const { user } = await requireAuth(request);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_AUDIO_SECONDS * BYTES_PER_SECOND) {
    throw new HttpError(413, "That's over 5 minutes. Record it in parts.");
  }
  await rateLimit(`speech:${user.id}`, 60, 86_400, "You've recorded a lot today. Type the rest, or try again tomorrow.");
  const pcm = new Uint8Array(await request.arrayBuffer());
  if (pcm.length < BYTES_PER_SECOND / 4) throw new HttpError(400, "That was too short to hear. Hold on a moment longer.");
  return Response.json({ text: await transcribe(pcm, speechLanguage(new URL(request.url).searchParams.get("lang"))) });
});
