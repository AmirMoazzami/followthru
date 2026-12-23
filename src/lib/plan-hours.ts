/** After midnight but long before getting up: still the end of yesterday, not a new day. */
export function isNight(minutes: number, wakeMinutes: number): boolean {
  return minutes < Math.min(4 * 60, wakeMinutes - 60);
}
