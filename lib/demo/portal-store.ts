import "server-only";

import { randomInt } from "node:crypto";

import { PORTAL_LOCK_MINUTES, PORTAL_MAX_ATTEMPTS } from "@/lib/portal/rules";

/** Demo stand-in for patient_portal_tokens (016): plain codes in memory. */

type DemoPortalCode = { clinicId: string; patientId: string; failed: number; lockedUntil: number; revoked: boolean };

const KEY = "__clinicSuiteDemoPortalCodes";
const g = globalThis as unknown as Record<string, Map<string, DemoPortalCode> | undefined>;
function codes(): Map<string, DemoPortalCode> {
  return (g[KEY] ??= new Map());
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

export function demoIssuePortalCode(clinicId: string, patientId: string): string {
  demoRevokePortalCodes(clinicId, patientId);
  const code = Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  codes().set(code, { clinicId, patientId, failed: 0, lockedUntil: 0, revoked: false });
  if (codes().size > 5000) codes().delete(codes().keys().next().value!);
  return code;
}

export function demoRevokePortalCodes(clinicId: string, patientId: string) {
  for (const entry of codes().values()) {
    if (entry.clinicId === clinicId && entry.patientId === patientId) entry.revoked = true;
  }
}

export type DemoPortalCheck =
  | { ok: true; clinicId: string; patientId: string }
  | { ok: false; error: "not_found" | "locked" }
  | { ok: false; error: "wrong_digits"; attemptsLeft: number };

/** Same rules as portal_verify(): 5 wrong tries lock the link for 30 minutes. */
export function demoCheckPortalCode(
  code: string,
  last4: string,
  mobileOf: (clinicId: string, patientId: string) => string | null,
  now: Date,
): DemoPortalCheck {
  const entry = codes().get(code);
  if (!entry || entry.revoked) return { ok: false, error: "not_found" };
  if (entry.lockedUntil > now.getTime()) return { ok: false, error: "locked" };
  const mobile = mobileOf(entry.clinicId, entry.patientId);
  if (!/^\d{4}$/.test(last4) || !mobile || !mobile.endsWith(last4)) {
    entry.failed += 1;
    if (entry.failed >= PORTAL_MAX_ATTEMPTS) {
      entry.failed = 0;
      entry.lockedUntil = now.getTime() + PORTAL_LOCK_MINUTES * 60_000;
      return { ok: false, error: "locked" };
    }
    return { ok: false, error: "wrong_digits", attemptsLeft: PORTAL_MAX_ATTEMPTS - entry.failed };
  }
  entry.failed = 0;
  entry.lockedUntil = 0;
  return { ok: true, clinicId: entry.clinicId, patientId: entry.patientId };
}
