"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { clientIp } from "@/lib/security/client-ip";
import { takeToken, type ThrottleRule } from "@/lib/security/throttle";
import { verifyTurnstile } from "@/lib/security/turnstile";
import { SIGNUP_TURNSTILE_ACTION } from "@/lib/signup/constants";
import { createTrial, isSlugAvailable } from "@/lib/signup/create-trial";
import { type TrialSignupErrors, parseTrialSignup } from "@/lib/signup/validate";
import { parseSlug } from "@/lib/admin/validate";
import { DEMO_STAFF_COOKIE, DEMO_STAFF_VALUE, isDemoStaffEnabled } from "@/lib/staff/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { DEMO_COOKIE } from "@/lib/tenant";

export type SignupState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors: TrialSignupErrors };

const MIN_FILL_MS = 4000;
const SIGNUP_RULE: ThrottleRule = { limit: 3, windowMs: 60 * 60_000 };
const SLUG_CHECK_RULE: ThrottleRule = { limit: 40, windowMs: 10 * 60_000 };

function siteUrl(): string | null {
  return process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? null;
}

function fail(message: string, fieldErrors: TrialSignupErrors = {}): SignupState {
  return { status: "error", message, fieldErrors };
}

/** True when this deployment can take sign-ups: a database, or the in-memory demo. */
export async function signupAvailable(): Promise<boolean> {
  return isSupabaseConfigured() || isDemoStaffEnabled();
}

/** 14-day free trial sign-up (/signup). Same bot checks as "Book a demo". */
export async function startTrial(_prev: SignupState, formData: FormData): Promise<SignupState> {
  if (!(await signupAvailable())) return fail("Sign-up is not open on this site yet.");

  const startedAt = Number(formData.get("startedAt"));
  if (formData.get("website") || !Number.isFinite(startedAt) || Date.now() - startedAt < MIN_FILL_MS) {
    return fail("Something went wrong. Please try again in a moment.");
  }

  const parsed = parseTrialSignup(formData);
  if (!parsed.ok) return fail("Please check the highlighted fields.", parsed.errors);

  const ip = await clientIp();
  if (!takeToken("trial-signup", ip, SIGNUP_RULE, Date.now())) {
    return fail("Too many sign-ups from this connection. Please try again later.");
  }
  const token = formData.get("cf-turnstile-response");
  const human = await verifyTurnstile(typeof token === "string" ? token : "", ip, SIGNUP_TURNSTILE_ACTION);
  if (!human.ok && human.reason !== "unavailable") return fail("Please complete the security check and try again.");

  const result = await createTrial(parsed.value, new Date(), siteUrl());
  if (!result.ok) {
    return fail(result.message, result.field ? { [result.field]: result.message } : {});
  }

  if (result.mode === "demo") {
    const cookieStore = await cookies();
    const options = { path: "/", httpOnly: true, sameSite: "lax" as const, maxAge: 60 * 60 * 8 };
    cookieStore.set(DEMO_STAFF_COOKIE, DEMO_STAFF_VALUE, options);
    cookieStore.set(DEMO_COOKIE, result.slug, options);
    redirect("/app/setup?welcome=trial");
  }
  if (result.needsConfirmation) {
    redirect(`/signup/check-email?email=${encodeURIComponent(parsed.value.email)}`);
  }
  redirect("/app/setup?welcome=trial");
}

/** Live "is this web address free?" check for the form. */
export async function checkSlug(raw: string): Promise<{ ok: boolean; message: string | null }> {
  if (!(await signupAvailable())) return { ok: false, message: null };
  const parsed = parseSlug(raw);
  if (!parsed.ok) return { ok: false, message: parsed.error };
  if (parsed.value.startsWith("demo-") || parsed.value.length < 3) {
    return { ok: false, message: "Pick a web address with at least 3 characters." };
  }
  const ip = await clientIp();
  if (!takeToken("trial-slug", ip, SLUG_CHECK_RULE, Date.now())) return { ok: false, message: null };
  return (await isSlugAvailable(parsed.value))
    ? { ok: true, message: null }
    : { ok: false, message: "That web address is already taken. Try another." };
}
