import "server-only";

/**
 * Small fixed-window rate limiter kept in memory (per server instance). It
 * blunts scripted floods of the public booking form; it is not a hard global
 * limit on serverless hosting, where Turnstile and the database's
 * "3 upcoming bookings per mobile" rule do the heavy lifting.
 */

type Bucket = { count: number; resetAt: number };

const store: Map<string, Bucket> = ((globalThis as { __bookingThrottle?: Map<string, Bucket> }).__bookingThrottle ??=
  new Map());

const MAX_KEYS = 10_000;

export type ThrottleRule = { limit: number; windowMs: number };

export const BOOKING_SUBMIT_RULE: ThrottleRule = { limit: 5, windowMs: 10 * 60_000 };
export const SLOT_LOOKUP_RULE: ThrottleRule = { limit: 60, windowMs: 60_000 };
/** Patient cancel/reschedule page: digit checks, slot lookups and changes together. */
export const MANAGE_RULE: ThrottleRule = { limit: 30, windowMs: 10 * 60_000 };
/** QR check-in: lobby Wi-Fi can put many patients behind one IP, so this is generous. */
export const CHECKIN_RULE: ThrottleRule = { limit: 30, windowMs: 10 * 60_000 };

/** Returns true when the call is allowed (and counts it). */
export function takeToken(scope: string, key: string | null, rule: ThrottleRule, nowMs: number): boolean {
  if (!key) return true;
  const id = `${scope}:${key}`;
  const bucket = store.get(id);
  if (!bucket || bucket.resetAt <= nowMs) {
    if (store.size >= MAX_KEYS) {
      for (const [k, b] of store) if (b.resetAt <= nowMs) store.delete(k);
      if (store.size >= MAX_KEYS) store.clear();
    }
    store.set(id, { count: 1, resetAt: nowMs + rule.windowMs });
    return true;
  }
  if (bucket.count >= rule.limit) return false;
  bucket.count++;
  return true;
}
