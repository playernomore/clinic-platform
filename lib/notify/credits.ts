import "server-only";

import { cache } from "react";

import { demoClinicById } from "@/lib/demo/clinic-registry";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { smsCreditsFor } from "./sms-credits-rules";

/**
 * Prepaid SMS credits (019). A clinic sends SMS while it has credits; email is
 * free for every clinic. The server spends credits BEFORE it sends and gives
 * them back when the provider rejects the SMS, so a failed send costs nothing.
 */

/** The clinic's SMS credit balance. Read with the service role. */
export const smsCreditBalance = cache(async (clinicId: string): Promise<number> => {
  if (!isSupabaseConfigured()) return demoClinicById(clinicId)?.sms_credits_balance ?? 0;
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return 0;
  try {
    const { data, error } = await createAdminClient()
      .from("clinics")
      .select("sms_credits_balance")
      .eq("id", clinicId)
      .maybeSingle();
    if (error) throw error;
    return data?.sms_credits_balance ?? 0;
  } catch {
    console.error("sms credit lookup failed");
    return 0;
  }
});

function serviceRoleAvailable(): boolean {
  return !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;
}

type Job = { clinicId: string; reference: string };
type Reason = "confirmation" | "reminder";

/** True when credits were spent and the SMS may be sent. */
export async function spendSmsCredits(job: Job, reason: Reason, text: string): Promise<boolean> {
  if (!serviceRoleAvailable()) return false;
  const { data, error } = await createAdminClient().rpc("spend_sms_credits", {
    p_clinic_id: job.clinicId,
    p_booking_ref: job.reference,
    p_reason: reason,
    p_credits: smsCreditsFor(text),
  });
  if (error) {
    console.error("spend_sms_credits failed:", error.message);
    return false;
  }
  return data !== null;
}

export async function refundSmsCredits(job: Job, reason: Reason): Promise<void> {
  if (!serviceRoleAvailable()) return;
  const { error } = await createAdminClient().rpc("refund_sms_credits", {
    p_clinic_id: job.clinicId,
    p_booking_ref: job.reference,
    p_reason: reason,
  });
  if (error) console.error("refund_sms_credits failed:", error.message);
}
