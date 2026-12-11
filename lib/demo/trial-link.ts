import type { PlanTier } from "@/types/database";

/**
 * The real sign-up page, used by the demo's "Start free trial" button.
 * The demo keeps everything in memory, so a visitor who wants to keep using
 * the app must sign up on the production app, not on the demo host.
 * NEXT_PUBLIC_TRIAL_SIGNUP_URL overrides it (e.g. for a staging app).
 */
export const TRIAL_SIGNUP_URL =
  process.env.NEXT_PUBLIC_TRIAL_SIGNUP_URL || "https://veltycare.veltysolutions.com/signup";

/** Sign-up link with the package preselected (the signup page reads ?package=A|B|C). */
export function trialSignupHref(tier?: PlanTier | null): string {
  const url = new URL(TRIAL_SIGNUP_URL);
  if (tier) url.searchParams.set("package", tier);
  url.searchParams.set("from", "demo");
  return url.toString();
}
