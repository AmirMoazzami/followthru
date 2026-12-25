import { describe, expect, it } from "vitest";
import { BYTES_PER_SECOND, pauseFinder, splitAtPauses } from "@/lib/audio";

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

describe("hearing a pause while someone talks", () => {
  const talk = [0.1, 0.16, 0.08, 0.14, 0.2, 0.12];
  /** At which reading a pause was first heard, or null. The first reading is the room before anyone speaks. */
  const firstPause = (readings: number[]) => {
    const pausing = pauseFinder();
    const at = readings.findIndex((r) => pausing(r));
    return at === -1 ? null : at;
  };
  const talking = (n: number, room = 0) => Array.from({ length: n }, (_, i) => talk[i % talk.length] + room);

  it("finds one in a quiet room and in a loud one", () => {
    expect(firstPause([0.002, ...talking(50), 0.002, 0.002, 0.002])).toBe(53);
    expect(firstPause([0.03, ...talking(50, 0.03), 0.031, 0.03, 0.032])).toBe(53);
  });

  it("isn't fooled by the gap between two words", () => {
    expect(firstPause([0.002, ...talking(20), 0.002, 0.002, ...talking(20), 0.002, ...talking(20)])).toBeNull();
  });
});
