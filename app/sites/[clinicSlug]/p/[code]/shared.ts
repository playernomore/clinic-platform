import "server-only";

import { clientIp } from "@/lib/security/client-ip";
import { MANAGE_RULE, takeToken } from "@/lib/security/throttle";
import { getSiteClinic } from "@/lib/site";
import { isValidSlug } from "@/lib/tenant";
import { currentTime } from "@/lib/time";
import { PORTAL_CODE_PATTERN, type PortalFailure } from "@/lib/portal/rules";

export type PortalSite = NonNullable<Awaited<ReturnType<typeof getSiteClinic>>>;

export const PORTAL_NOT_FOUND =
  "This link isn't valid or has been turned off. Please ask the clinic for a new portal link.";

export function portalFailureMessage(failure: PortalFailure, phone: string | null): { message: string; lockedOut?: boolean } {
  switch (failure.error) {
    case "wrong_digits":
      return {
        message: `Those digits don't match the mobile number the clinic has on file. ${failure.attemptsLeft} ${failure.attemptsLeft === 1 ? "try" : "tries"} left.`,
      };
    case "locked":
      return { message: "Too many wrong tries. This link is locked for 30 minutes.", lockedOut: true };
    case "unpaid":
      return { message: "This document will open once the clinic confirms your payment." };
    case "not_allowed":
      return { message: "This visit is already paid or no longer active." };
    case "not_found":
      return { message: PORTAL_NOT_FOUND };
    default:
      return { message: `Something went wrong. Please try again${phone ? ` or call the clinic at ${phone}` : ""}.` };
  }
}

/** Valid site + code + digits shape, and the per-IP throttle (shared with /m links). */
export async function preparePortal(input: {
  slug: unknown;
  code: unknown;
  last4: unknown;
}): Promise<{ site: PortalSite; code: string; last4: string; now: Date } | { error: string }> {
  const site = typeof input.slug === "string" && isValidSlug(input.slug) ? await getSiteClinic(input.slug) : null;
  if (!site || typeof input.code !== "string" || !PORTAL_CODE_PATTERN.test(input.code)) return { error: PORTAL_NOT_FOUND };
  if (typeof input.last4 !== "string" || !/^\d{4}$/.test(input.last4)) {
    return { error: "Enter the last 4 digits of your mobile number." };
  }
  const now = currentTime();
  if (!takeToken("portal", await clientIp(), MANAGE_RULE, now.getTime())) {
    return { error: "Too many requests. Please wait a few minutes and try again." };
  }
  return { site, code: input.code, last4: input.last4, now };
}
