import "server-only";

import { cache } from "react";

import { demoClinicById } from "@/lib/demo/clinic-registry";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * SMS confirmations are a paid add-on (clinics.sms_addon_enabled, set by the
 * platform). Email confirmations are free for every clinic. Read with the
 * service role because the public clinic lookup does not expose the flag.
 */

export const smsAddonEnabled = cache(async (clinicId: string): Promise<boolean> => {
  // Demo (no Supabase): the in-memory clinic registry; Package C demo has it on.
  if (!isSupabaseConfigured()) return demoClinicById(clinicId)?.sms_addon_enabled ?? false;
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
