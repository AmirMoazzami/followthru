import { describe, expect, it } from "vitest";
import { BYTES_PER_SECOND, splitAtPauses } from "@/lib/audio";

/** Loud noise for `seconds`, silent for half a second from `pauseAt`. */
function speech(seconds: number, pauseAt?: number) {
  const samples = new Int16Array((seconds * BYTES_PER_SECOND) / 2).map((_, i) => (i % 2 ? 8000 : -8000));
  if (pauseAt !== undefined) samples.fill(0, (pauseAt * BYTES_PER_SECOND) / 2, ((pauseAt + 0.5) * BYTES_PER_SECOND) / 2);
  return new Uint8Array(samples.buffer);
}

describe("splitting a recording", () => {
  it("leaves a short one whole", () => {
    expect(splitAtPauses(speech(9)).map((p) => p.length)).toEqual([9 * BYTES_PER_SECOND]);
    expect(splitAtPauses(new Uint8Array(0))).toEqual([]);
  });

  it("cuts in the pause and loses nothing", () => {
    const pcm = speech(20, 12);
    const parts = splitAtPauses(pcm);
    expect(parts).toHaveLength(2);
    const cut = parts[0].length / BYTES_PER_SECOND;
    expect(cut).toBeGreaterThanOrEqual(12);
    expect(cut).toBeLessThanOrEqual(12.5);
    expect(Buffer.concat(parts).equals(Buffer.from(pcm))).toBe(true);
  });

  it("keeps every part under 15 seconds when nobody pauses", () => {
    const parts = splitAtPauses(speech(70));
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(15 * BYTES_PER_SECOND);
    expect(parts.reduce((n, p) => n + p.length, 0)).toBe(70 * BYTES_PER_SECOND);
  });
});
