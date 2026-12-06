import "server-only";

import { cache } from "react";

import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * SMS confirmations are a paid add-on (clinics.sms_addon_enabled, set by the
 * platform). Email confirmations are free for every clinic. Read with the
 * service role because the public clinic lookup does not expose the flag.
 */

/** Demo data without Supabase: only the Package C demo has the add-on (matches seed.sql). */
const DEMO_SMS_ADDON = new Set(["c0000000-0000-4000-8000-00000000000c"]);

export const smsAddonEnabled = cache(async (clinicId: string): Promise<boolean> => {
  if (!isSupabaseConfigured()) return DEMO_SMS_ADDON.has(clinicId);
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return false;
  try {
    const { data, error } = await createAdminClient()
      .from("clinics")
      .select("sms_addon_enabled")
      .eq("id", clinicId)
      .maybeSingle();
    if (error) throw error;
    return data?.sms_addon_enabled ?? false;
  } catch {
    console.error("sms add-on lookup failed");
    return false;
  }
});
