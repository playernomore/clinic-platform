import type { ClinicStatus } from "@/types/database";

/**
 * 14-day free trial (021) + 7-day grace (022). A clinic on trial has status
 * "trial" and a trial_ends_at (end of the free 14 days). For TRIAL_GRACE_DAYS
 * after that everything still works ("grace"); then it is locked ("ended").
 * No cron needed: clinic_trial_ended() in SQL is the same test.
 */
export const TRIAL_DAYS = 14;
export const TRIAL_EXTEND_DAYS = 7;
/** Days after the trial ends before the clinic is locked. Mirrors 022. */
export const TRIAL_GRACE_DAYS = 7;
/** Storage during the trial, whatever package was picked (1 GB). */
export const TRIAL_STORAGE_QUOTA_BYTES = 1024 ** 3;
/** The banner turns amber in the last days. */
export const TRIAL_WARN_DAYS = 3;

const DAY_MS = 86_400_000;

export type TrialInfo =
  | { state: "none" }
  | { state: "running"; endsAt: Date; daysLeft: number; warn: boolean }
  | { state: "grace"; endsAt: Date; locksAt: Date; daysLeft: number }
  | { state: "ended"; endsAt: Date; locksAt: Date };

type TrialFields = { status: ClinicStatus; trial_ends_at: string | null };

export function trialInfo(clinic: TrialFields, now: Date): TrialInfo {
  if (clinic.status !== "trial" || !clinic.trial_ends_at) return { state: "none" };
  const endsAt = new Date(clinic.trial_ends_at);
  const msLeft = endsAt.getTime() - now.getTime();
  if (Number.isNaN(msLeft)) return { state: "none" };
  if (!(msLeft > 0)) {
    const locksAt = new Date(endsAt.getTime() + TRIAL_GRACE_DAYS * DAY_MS);
    const graceLeft = locksAt.getTime() - now.getTime();
    if (graceLeft > 0) return { state: "grace", endsAt, locksAt, daysLeft: Math.ceil(graceLeft / DAY_MS) };
    return { state: "ended", endsAt, locksAt };
  }
  const daysLeft = Math.ceil(msLeft / DAY_MS);
  return { state: "running", endsAt, daysLeft, warn: daysLeft <= TRIAL_WARN_DAYS };
}

export function isTrialEnded(clinic: TrialFields, now: Date): boolean {
  return trialInfo(clinic, now).state === "ended";
}

export function trialEndFrom(start: Date, days = TRIAL_DAYS): string {
  return new Date(start.getTime() + days * DAY_MS).toISOString();
}

/** Extending starts from the later of now and the current end, so an ended trial gets the full extra days. */
export function extendedTrialEnd(current: string | null, now: Date, days = TRIAL_EXTEND_DAYS): string {
  const base = Math.max(now.getTime(), current ? new Date(current).getTime() : 0);
  return trialEndFrom(new Date(base), days);
}

export function formatTrialDate(date: Date): string {
  return date.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" });
}

export const TRIAL_ENDED_ERROR = "trial_ended";
export const TRIAL_ENDED_MESSAGE =
  "Your free trial has ended, so new patients, visits and records can't be added. Contact VELTY Care to subscribe.";
