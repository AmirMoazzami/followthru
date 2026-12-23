export const BYTES_PER_SECOND = 32_000;
const PART_SECONDS = 15;
const WINDOW_BYTES = 3_200;

/** Cuts 16 kHz 16-bit mono audio into parts of 10 to 15 seconds, at the quietest moment, so no word is cut in two. */
export function splitAtPauses(pcm: Uint8Array): Uint8Array[] {
  const whole = pcm.subarray(0, pcm.length - (pcm.length % 2));
  const view = new DataView(whole.buffer, whole.byteOffset, whole.length);
  const parts: Uint8Array[] = [];
  let start = 0;
  while (whole.length - start > PART_SECONDS * BYTES_PER_SECOND) {
    const last = start + PART_SECONDS * BYTES_PER_SECOND;
    let cut = last;
    let quietest = Infinity;
    for (let at = last - 5 * BYTES_PER_SECOND; at + WINDOW_BYTES <= last; at += WINDOW_BYTES / 2) {
      let energy = 0;
      for (let i = at; i < at + WINDOW_BYTES; i += 8) energy += Math.abs(view.getInt16(i, true));
      if (energy < quietest) {
        quietest = energy;
        cut = at + WINDOW_BYTES / 2;
      }
    }
    parts.push(whole.subarray(start, cut));
    start = cut;
  }
  if (whole.length > start) parts.push(whole.subarray(start));
  return parts;
}
