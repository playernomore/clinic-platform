import "server-only";

import { appUrl, sendBillingEmail } from "@/lib/subscription/data";
import { welcomeEmail } from "@/lib/subscription/emails";

import { newClinicRow } from "@/lib/admin/data";
import { ensureClinicRoute, isClinicAddressTaken } from "@/lib/cloudflare/routes";
import { DemoRegistryError, demoClinicBySlug, demoCreateClinic } from "@/lib/demo/clinic-registry";
import { demoLeads } from "@/lib/demo/lead-store";
import { demoLogAudit } from "@/lib/demo/staff-store";
import { PLANS } from "@/lib/plans";
import { packageDefaults } from "@/lib/settings/limits";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { reportTrial } from "@/lib/velty-core/intake";
import { TRIAL_DAYS, TRIAL_STORAGE_QUOTA_BYTES, trialEndFrom } from "@/lib/trial";
import type { SalesLeadRow } from "@/types/database";

import type { TrialSignup } from "./validate";

export type CreateTrialResult =
  | { ok: true; mode: "demo"; slug: string }
  | { ok: true; mode: "supabase"; needsConfirmation: boolean }
  | { ok: false; field?: "slug" | "email"; message: string };

const SLUG_TAKEN = "That web address is already taken. Try another.";
const FAILED = "We couldn't create your clinic just now. Please try again in a few minutes.";

function trialRow(input: TrialSignup, now: Date) {
  const limits = { ...packageDefaults(input.tier), storage_quota_bytes: TRIAL_STORAGE_QUOTA_BYTES };
  return newClinicRow(
    {
      name: input.clinic,
      slug: input.slug,
      tier: input.tier,
      customDomain: null,
      specialty: input.specialty,
      city: input.city,
      limits,
    },
    "trial",
    trialEndFrom(now),
  );
}

function leadFields(input: TrialSignup, clinicId: string) {
  return {
    name: input.name,
    clinic_name: input.clinic,
    specialty: input.specialty,
    city: input.city,
    mobile: input.mobile,
    email: input.email,
    doctors: null,
    branches: null,
    message: `Started a ${TRIAL_DAYS}-day free trial of Package ${input.tier} (${PLANS[input.tier].name}).`,
    interested_tier: input.tier,
    source: "trial" as const,
    status: "new" as const,
    lost_reason: null,
    next_follow_up_on: null,
    converted_clinic_id: clinicId,
  };
}

export async function isSlugAvailable(slug: string): Promise<boolean> {
  const supabase = await createClient();
  if (!supabase) return !demoClinicBySlug(slug);
  const { data } = await createAdminClient().from("clinics").select("id").eq("slug", slug).maybeSingle();
  return !data;
}

/**
 * Creates a trial clinic and its owner.
 * Demo (no Supabase): in the in-memory registry; the caller signs in as the demo owner.
 * Supabase: signUp() (sends the confirmation email), then the clinic, the owner
 * membership, an audit row and a sales lead with the service role. If the
 * clinic cannot be created the new account is removed again.
 */
export async function createTrial(input: TrialSignup, now: Date, siteUrl: string | null): Promise<CreateTrialResult> {
  const supabase = await createClient();

  if (!supabase) {
    try {
      const clinic = demoCreateClinic(trialRow(input, now), input.email, now);
      demoLogAudit(clinic.id, "trial.signup", "clinics", clinic.id, { tier: input.tier, owner: input.email }, now);
      const stamp = now.toISOString();
      const lead: SalesLeadRow = { id: crypto.randomUUID(), created_at: stamp, updated_at: stamp, ...leadFields(input, clinic.id) };
      demoLeads().leads.set(lead.id, lead);
      return { ok: true, mode: "demo", slug: clinic.slug };
    } catch (error) {
      if (error instanceof DemoRegistryError) return { ok: false, field: "slug", message: SLUG_TAKEN };
      throw error;
    }
  }

  const admin = createAdminClient();
  if (!(await isSlugAvailable(input.slug))) return { ok: false, field: "slug", message: SLUG_TAKEN };
  // Another VELTY product (e.g. a VELTYStudio studio) may already use <slug>.veltysolutions.com.
  if (await isClinicAddressTaken(input.slug)) return { ok: false, field: "slug", message: SLUG_TAKEN };

  const { data: auth, error: signUpError } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      data: { full_name: input.name },
      emailRedirectTo: siteUrl ? `${siteUrl}/auth/confirm?next=/app` : undefined,
    },
  });
  if (signUpError || !auth.user) {
    if (signUpError?.code === "user_already_exists" || signUpError?.code === "email_exists") {
      return { ok: false, field: "email", message: "This email already has an account. Sign in instead." };
    }
    if (signUpError?.code === "weak_password") {
      return { ok: false, message: "Choose a stronger password (mix letters, numbers and symbols)." };
    }
    console.error("trial signUp failed:", signUpError?.code ?? "no user");
    return { ok: false, message: FAILED };
  }
  // With email confirmation on, Supabase hides existing accounts: the user comes back with no identities.
  if (!auth.user.identities?.length) {
    return { ok: false, field: "email", message: "This email already has an account. Sign in instead." };
  }
  const userId = auth.user.id;

  const { data: clinic, error: clinicError } = await admin.from("clinics").insert(trialRow(input, now)).select("id").single();
  if (clinicError || !clinic) {
    await admin.auth.admin.deleteUser(userId);
    if (supabase && auth.session) await supabase.auth.signOut();
    if (clinicError?.code === "23505") return { ok: false, field: "slug", message: SLUG_TAKEN };
    console.error("trial clinic insert failed:", clinicError?.code);
    return { ok: false, message: FAILED };
  }

  const { error: memberError } = await admin
    .from("clinic_members")
    .insert({ clinic_id: clinic.id, user_id: userId, role: "owner" });
  if (memberError) {
    await admin.from("clinics").delete().eq("id", clinic.id);
    await admin.auth.admin.deleteUser(userId);
    if (auth.session) await supabase.auth.signOut();
    console.error("trial owner membership failed:", memberError.code);
    return { ok: false, message: FAILED };
  }

  const { error: auditError } = await admin.from("audit_logs").insert({
    clinic_id: clinic.id,
    actor_id: userId,
    action: "trial.signup",
    target_table: "clinics",
    target_id: clinic.id,
    details: { tier: input.tier },
  });
  if (auditError) console.error("trial audit failed:", auditError.code);

  const { error: leadError } = await admin.from("sales_leads").insert(leadFields(input, clinic.id));
  if (leadError) console.error("trial lead failed:", leadError.code);

  // Copy the trial to VELTY Admin (best effort, never blocks the sign-up).
  await reportTrial({
    clinicId: clinic.id,
    clinicName: input.clinic,
    ownerName: input.name,
    ownerEmail: input.email,
    ownerMobile: input.mobile,
    tier: input.tier,
    trialEndsAt: trialEndFrom(now),
  });

  // Switch on <slug>.veltysolutions.com. A failure doesn't undo the sign-up: admin can retry it.
  const route = await ensureClinicRoute(input.slug);
  if (route.status === "error" || route.status === "taken") console.error("trial route failed:", route.status);

  // 024: welcome email (once per clinic). A failure never blocks the sign-up.
  await sendBillingEmail(
    clinic.id,
    "welcome",
    "signup",
    welcomeEmail({ name: input.clinic, plan_tier: input.tier }, new Date(trialEndFrom(now)), appUrl()),
    input.email,
  ).catch((error) => console.error("welcome email failed:", error instanceof Error ? error.message : "unknown"));

  return { ok: true, mode: "supabase", needsConfirmation: !auth.session };
}
