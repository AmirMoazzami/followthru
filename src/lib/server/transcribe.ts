import "server-only";
import { StartStreamTranscriptionCommand, TranscribeStreamingClient, type LanguageCode } from "@aws-sdk/client-transcribe-streaming";
import { serverConfig } from "./config";
import { HttpError } from "./http";
import { splitAtPauses, BYTES_PER_SECOND } from "@/lib/audio";

export const MAX_AUDIO_SECONDS = 300;
const FRAME_BYTES = 6400;
/** Amazon Transcribe allows 25 at once for everyone together, and parts of a long recording arrive while it goes on. */
const PARALLEL = 4;
const TRIES = 3;
const LANGUAGES = ["en-US", "en-GB", "en-AU", "es-US", "es-ES", "fr-FR", "fr-CA", "de-DE", "it-IT", "pt-BR", "ja-JP", "ko-KR", "zh-CN", "hi-IN"];

let client: TranscribeStreamingClient | null = null;

export function speechLanguage(wanted: string | null): string {
  if (!wanted) return "en-US";
  return LANGUAGES.find((l) => l === wanted) ?? LANGUAGES.find((l) => l.slice(0, 2) === wanted.slice(0, 2)) ?? "en-US";
}

async function transcribePart(pcm: Uint8Array, language: string): Promise<string> {
  async function* frames() {
    for (let i = 0; i < pcm.length; i += FRAME_BYTES) yield { AudioEvent: { AudioChunk: pcm.subarray(i, i + FRAME_BYTES) } };
  }
  const res = await client!.send(
    new StartStreamTranscriptionCommand({
      LanguageCode: language as LanguageCode,
      MediaEncoding: "pcm",
      MediaSampleRateHertz: 16_000,
      AudioStream: frames(),
    }),
    { abortSignal: AbortSignal.timeout(60_000) },
  );
  const said: string[] = [];
  for await (const event of res.TranscriptResultStream ?? []) {
    for (const result of event.TranscriptEvent?.Transcript?.Results ?? []) {
      if (!result.IsPartial) said.push(result.Alternatives?.[0]?.Transcript ?? "");
    }
  }
  return said.join(" ");
}

/** A busy moment or a dropped connection shouldn't cost anyone their words. */
async function transcribeSurely(pcm: Uint8Array, language: string): Promise<string> {
  for (let left = TRIES - 1; ; left--) {
    try {
      return await transcribePart(pcm, language);
    } catch (error) {
      if (left === 0) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 + Math.random() * 1000));
    }
  }
}

/** 16 kHz mono 16-bit speech to text. The audio is streamed to Amazon Transcribe and never stored. */
export async function transcribe(pcm: Uint8Array, language: string): Promise<string> {
  const region = serverConfig.awsAiRegion();
  if (!region) throw new HttpError(404, "Talking isn't set up on this server yet. Type instead.");
  if (pcm.length > MAX_AUDIO_SECONDS * BYTES_PER_SECOND) throw new HttpError(413, "That's over 5 minutes. Record it in parts.");
  client ??= new TranscribeStreamingClient({ region });
  // Speech comes back only a few times faster than it was spoken, so long recordings go in parts.
  const parts = splitAtPauses(pcm);
  const texts: string[] = new Array(parts.length).fill("");
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, parts.length) }, async () => {
      while (next < parts.length) {
        const i = next++;
        texts[i] = await transcribeSurely(parts[i], language);
      }
    }),
  );
  return texts.join(" ").replace(/\s+/g, " ").trim();
}
