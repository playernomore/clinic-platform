import "server-only";

import { cache } from "react";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import type { ClinicRow, MemberRole } from "@/types/database";
import { demoClinicBySlug, demoClinicList } from "@/lib/demo/clinic-registry";
import { demoUsedBytes } from "@/lib/demo/staff-store";
import { PLANS } from "@/lib/plans";
import { createClient } from "@/lib/supabase/server";
import { DEMO_COOKIE } from "@/lib/tenant";
import { parseThemeConfig } from "@/lib/theme";
import { currentTime } from "@/lib/time";
import { DEMO_STAFF_COOKIE, DEMO_STAFF_USER_ID, hasDemoStaffSession } from "./session";

export type StaffClinic = Pick<
  ClinicRow,
  | "id"
  | "slug"
  | "name"
  | "plan_tier"
  | "max_doctors"
  | "max_staff"
  | "storage_quota_bytes"
  | "storage_used_bytes"
  | "drive_sync_enabled"
  | "reports_addon_enabled"
  | "billing_addon_enabled"
  | "billing_vat_registered"
  | "has_dispensary"
  | "has_custom_templates"
  | "has_audit_logs"
  | "has_staff_chat"
  | "has_online_payments"
  | "sms_credits_balance"
  | "max_branches"
  | "rx_logo_path"
  | "clinic_address"
  | "clinic_phone"
  | "theme_config"
  | "status"
  | "trial_ends_at"
  | "paid_until"
  | "billing_cycle"
>;

export type StaffContext = {
  /** "demo" = in-memory demo store (no Supabase configured). */
  mode: "supabase" | "demo";
  userId: string;
  role: MemberRole;
  clinic: StaffClinic;
  theme: ReturnType<typeof parseThemeConfig>;
  plan: (typeof PLANS)[keyof typeof PLANS];
};

/**
 * Who is signed in and which clinic they are working in, once per request.
 * Redirects to /login when signed out; returns null when the account has no
 * active clinic membership. The Sales Demo Bar's cookie picks the clinic for
 * accounts that belong to several.
 */
export const getStaffContext = cache(async (): Promise<StaffContext | null> => {
  const cookieStore = await cookies();
  await io();
  const activeSlug = cookieStore.get(DEMO_COOKIE)?.value;

  if (hasDemoStaffSession(cookieStore.get(DEMO_STAFF_COOKIE)?.value)) {
    const tenant = (activeSlug && demoClinicBySlug(activeSlug)) || demoClinicList()[0];
    const clinic: StaffClinic = { ...tenant, storage_used_bytes: demoUsedBytes(tenant.id, currentTime()) };
    return build("demo", DEMO_STAFF_USER_ID, "owner", clinic);
  }

  const supabase = await createClient();
  if (!supabase) redirect("/login");

  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) redirect("/login?next=/app");

  const { data: memberships } = await supabase
    .from("clinic_members")
    .select("clinic_id, role")
    .eq("user_id", userId)
    .eq("is_active", true);
  if (!memberships?.length) return null;

  const { data: clinics } = await supabase
    .from("clinics")
    .select(
      "id, slug, name, plan_tier, max_doctors, max_staff, storage_quota_bytes, storage_used_bytes, drive_sync_enabled, reports_addon_enabled, billing_addon_enabled, billing_vat_registered, has_dispensary, has_custom_templates, has_audit_logs, has_staff_chat, has_online_payments, sms_credits_balance, max_branches, rx_logo_path, clinic_address, clinic_phone, theme_config, status, trial_ends_at, paid_until, billing_cycle",
    )
    .in(
      "id",
      memberships.map((membership) => membership.clinic_id),
    );
  const clinic = clinics?.find((item) => item.slug === activeSlug) ?? clinics?.[0];
  if (!clinic) return null;

  const role = memberships.find((membership) => membership.clinic_id === clinic.id)?.role ?? "secretary";
  return build("supabase", userId, role, clinic);
});

function build(mode: StaffContext["mode"], userId: string, role: MemberRole, clinic: StaffClinic): StaffContext {
  return {
    mode,
    userId,
    role,
    clinic,
    theme: parseThemeConfig(clinic.theme_config),
    plan: PLANS[clinic.plan_tier],
  };
}

/** For pages: the context, or a redirect when there is no clinic to show. */
export async function requireStaffContext(): Promise<StaffContext> {
  const context = await getStaffContext();
  if (!context) redirect("/app");
  return context;
}
