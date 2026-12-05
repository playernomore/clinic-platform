const DAY_MS = 24 * 60 * 60 * 1000;
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000; // UTC+8, no daylight saving

/** Start (inclusive) and end (exclusive) of today in Philippine time, as ISO strings. */
export function getManilaDayRange(now: Date = new Date()): { start: string; end: string } {
  const start = Math.floor((now.getTime() + MANILA_OFFSET_MS) / DAY_MS) * DAY_MS - MANILA_OFFSET_MS;
  return { start: new Date(start).toISOString(), end: new Date(start + DAY_MS).toISOString() };
}

/** The current instant. Kept out of render code so components stay pure (call after `await io()`). */
export function currentTime(): Date {
  return new Date();
}
