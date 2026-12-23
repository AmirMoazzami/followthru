"use client";

import { ApiError } from "./api";

const RATE = 16_000;
export const MAX_RECORDING_SECONDS = 290;

export function canRecord(): boolean {
  return typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

export interface Recording {
  /** Stops listening and gives back what was said. */
  finish(): Promise<string>;
  cancel(): void;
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

export async function startRecording(): Promise<Recording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    throw new Error("FollowThru can't hear you. Allow the microphone in your settings, then try again.");
  }
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const release = () => stream.getTracks().forEach((t) => t.stop());
  recorder.start();
  return {
    cancel() {
      if (recorder.state !== "inactive") recorder.stop();
      release();
    },
    async finish() {
      await new Promise<void>((resolve) => {
        if (recorder.state === "inactive") return resolve();
        recorder.onstop = () => resolve();
        recorder.stop();
      });
      release();
      const pcm = await toPcm(new Blob(chunks, { type: recorder.mimeType }));
      const res = await fetch(`/api/transcribe?lang=${encodeURIComponent(navigator.language)}`, {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: pcm,
        credentials: "same-origin",
      });
      const data = (await res.json().catch(() => null)) as { text?: string; error?: string } | null;
      if (!res.ok) throw new ApiError(res.status, data?.error ?? "I couldn't turn that into text. Try again.");
      if (!data?.text) throw new Error("I didn't hear any words. Try again a little closer to the phone.");
      return data.text;
    },
  };
}
