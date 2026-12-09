import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isDemoModeEnabled } from "@/lib/tenant";

/**
 * Demo staff session. Only when Supabase is NOT configured and demo mode is on
 * (dev, or NEXT_PUBLIC_DEMO_MODE=true): /login offers "Enter demo" and this
 * cookie opens /app backed by the in-memory demo store. With Supabase
 * configured the cookie is ignored everywhere.
 */
export const DEMO_STAFF_COOKIE = "demo_staff";
export const DEMO_STAFF_VALUE = "sales";
export const DEMO_STAFF_USER_ID = "00000000-0000-4000-8000-00000000de30";

export function isDemoStaffEnabled(): boolean {
  return !isSupabaseConfigured() && isDemoModeEnabled();
}

export function hasDemoStaffSession(cookieValue: string | undefined | null): boolean {
  return isDemoStaffEnabled() && cookieValue === DEMO_STAFF_VALUE;
}

/**
 * Demo sign-in on the hosted demo. With Supabase configured and demo mode on,
 * /login offers "Package A/B/C" buttons that sign in as the seeded demo owner
 * accounts (supabase/seed.sql). The password stays on the server in
 * DEMO_LOGIN_PASSWORD. Never turn demo mode on for an environment holding real
 * clinic data.
 */
export const DEMO_OWNER_EMAILS = {
  A: "owner-a@demo.clinic.test",
  B: "owner-b@demo.clinic.test",
  C: "owner-c@demo.clinic.test",
} as const;

export function isDemoSignInEnabled(): boolean {
  return isSupabaseConfigured() && isDemoModeEnabled() && Boolean(process.env.DEMO_LOGIN_PASSWORD);
}
