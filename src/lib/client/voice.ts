"use client";

import { BYTES_PER_SECOND, pauseFinder } from "@/lib/audio";
import { ApiError } from "./api";

const RATE = 16_000;
/** In one go. After this the text so far is kept, and one more tap goes on. */
export const MAX_RECORDING_SECONDS = 60 * 60;
/** From here on a part ends at the next pause, so no word is cut in two. */
const PART_SECONDS = 40;
/** And here even without one. */
const PART_LIMIT_SECONDS = 70;
/** More than the server takes at once can pile up when the phone holds back our timer. */
const MOST_AT_ONCE = 240 * BYTES_PER_SECOND;
const TICK_MS = 100;
const RETRY_AFTER_MS = [0, 1_000, 3_000, 6_000];

export function canRecord(): boolean {
  return typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

export interface Recording {
  /** Stops listening and writes down what is left. When that fails nothing is lost: call it again. */
  finish(): Promise<{ problem: string | null }>;
  cancel(): void;
  /** True once going on makes no sense: the microphone is gone, or the server takes no more today. */
  stopped(): boolean;
}

interface Part {
  sound: Promise<Blob> | null;
  seconds: number;
  text: string | null;
}

/** Any recorded format to 16 kHz mono 16-bit samples, which is what the server transcribes. */
async function toPcm(blob: Blob): Promise<ArrayBuffer> {
  const audio = new AudioContext({ sampleRate: RATE });
  try {
    const decoded = await audio.decodeAudioData(await blob.arrayBuffer());
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
    const samples = new Int16Array(decoded.length);
    for (let i = 0; i < samples.length; i++) {
      const mixed = channels.reduce((sum, c) => sum + c[i], 0) / channels.length;
      samples[i] = Math.max(-1, Math.min(1, mixed)) * 0x7fff;
    }
    return samples.buffer;
  } finally {
    void audio.close();
  }
}

async function writeDown(pcm: ArrayBuffer): Promise<string> {
  const said: string[] = [];
  for (let at = 0; at < pcm.byteLength; at += MOST_AT_ONCE) {
    const piece = pcm.slice(at, at + MOST_AT_ONCE);
    // Shorter than any word. The server would turn it down.
    if (piece.byteLength < BYTES_PER_SECOND / 4) continue;
    const res = await fetch(`/api/transcribe?lang=${encodeURIComponent(navigator.language)}`, {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: piece,
      credentials: "same-origin",
      signal: AbortSignal.timeout(100_000),
    });
    const data = (await res.json().catch(() => null)) as { text?: string; error?: string } | null;
    if (!res.ok) throw new ApiError(res.status, data?.error ?? "I couldn't turn that into text.");
    if (data?.text) said.push(data.text);
  }
  return said.join(" ");
}

/** Phones mute the microphone when the screen locks. */
function keepScreenOn(): () => void {
  let lock: WakeLockSentinel | null = null;
  let over = false;
  const ask = async () => {
    if (over || document.visibilityState !== "visible") return;
    lock = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
    if (over) void lock?.release();
  };
  void ask();
  document.addEventListener("visibilitychange", ask);
  return () => {
    over = true;
    document.removeEventListener("visibilitychange", ask);
    void lock?.release().catch(() => undefined);
  };
}

/** Writes down what is said while it is being said, in parts. `onPart` gets them in order. */
export async function startRecording(onPart: (text: string) => void): Promise<Recording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    throw new Error("FollowThru can't hear you. Allow the microphone in your settings, then try again.");
  }

  const parts: Part[] = [];
  let problem: string | null = null;
  let refused = false;
  let over = false;

  const listen = () => {
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const started = Date.now();
    const sound = new Promise<Blob>((resolve) => {
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType }));
    });
    recorder.start();
    return {
      seconds: () => (Date.now() - started) / 1000,
      stop() {
        parts.push({ sound, seconds: (Date.now() - started) / 1000, text: null });
        if (recorder.state !== "inactive") recorder.stop();
      },
    };
  };

  let sending: Promise<void> | null = null;
  /** Goes on from the first part that isn't written down yet. Stops at the first that fails, so the order holds. */
  const send = () =>
    (sending ??= (async () => {
      for (const part of parts) {
        if (part.text !== null) continue;
        const blob = await part.sound!;
        let pcm = new ArrayBuffer(0);
        try {
          if (blob.size > 0) pcm = await toPcm(blob);
        } catch {
          if (part.seconds > 1) problem = "A few seconds of your recording couldn't be read. Check the text.";
        }
        try {
          part.text = await writeDown(pcm);
        } catch (error) {
          if (error instanceof ApiError && error.status < 500 && error.status !== 408) {
            refused = true;
            problem = error.message;
          }
          throw error;
        }
        part.sound = null;
        if (part.text) onPart(part.text);
      }
    })().finally(() => {
      sending = null;
    }));

  let now = listen();
  const audio = new AudioContext();
  const meter = audio.createAnalyser();
  const wave = new Float32Array(meter.fftSize);
  audio.createMediaStreamSource(stream).connect(meter);
  void audio.resume();
  const pausing = pauseFinder();
  const timer = setInterval(() => {
    meter.getFloatTimeDomainData(wave);
    const pause = pausing(Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length));
    const seconds = now.seconds();
    if (seconds < PART_SECONDS || (!pause && seconds < PART_LIMIT_SECONDS)) return;
    // The next one listens before this one stops, so nothing falls in between.
    const next = listen();
    now.stop();
    now = next;
    void send().catch(() => undefined);
  }, TICK_MS);
  const letScreenSleep = keepScreenOn();

  const stop = () => {
    if (over) return;
    over = true;
    clearInterval(timer);
    now.stop();
    stream.getTracks().forEach((t) => t.stop());
    void audio.close();
    letScreenSleep();
  };

  return {
    stopped: () => refused || stream.getAudioTracks().every((t) => t.readyState === "ended"),
    cancel: stop,
    async finish() {
      stop();
      for (const ms of RETRY_AFTER_MS) {
        if (refused) break;
        await new Promise((resolve) => setTimeout(resolve, ms));
        try {
          // The one already on its way may have begun before the last part was added.
          await send();
          await send();
          return { problem };
        } catch {
          // Tried again below, and by the person after that.
        }
      }
      if (refused) return { problem };
      throw new Error("I couldn't send all of it. Your recording is still here. Check your connection, then tap Try again.");
    },
  };
}
