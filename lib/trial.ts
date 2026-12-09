import type { ClinicStatus } from "@/types/database";

/**
 * 14-day free trial (021). A clinic on trial has status "trial" and a
 * trial_ends_at; once that time passes the trial has ended (no cron needed:
 * clinic_trial_ended() in SQL is the same test).
 */
export const TRIAL_DAYS = 14;
export const TRIAL_EXTEND_DAYS = 7;
/** Storage during the trial, whatever package was picked (1 GB). */
export const TRIAL_STORAGE_QUOTA_BYTES = 1024 ** 3;
/** The banner turns amber in the last days. */
export const TRIAL_WARN_DAYS = 3;

const DAY_MS = 86_400_000;

export type TrialInfo =
  | { state: "none" }
  | { state: "running"; endsAt: Date; daysLeft: number; warn: boolean }
  | { state: "ended"; endsAt: Date };

type TrialFields = { status: ClinicStatus; trial_ends_at: string | null };

export function trialInfo(clinic: TrialFields, now: Date): TrialInfo {
  if (clinic.status !== "trial" || !clinic.trial_ends_at) return { state: "none" };
  const endsAt = new Date(clinic.trial_ends_at);
  const msLeft = endsAt.getTime() - now.getTime();
  if (!(msLeft > 0)) return { state: "ended", endsAt };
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
  "Your free trial has ended, so new patients, visits and records can't be added. Contact VELTYCare to subscribe.";
