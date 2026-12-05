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
