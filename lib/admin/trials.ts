import "server-only";

import type { PlatformAdmin } from "@/lib/admin/auth";
import { listClinics } from "@/lib/admin/data";
import { PLANS } from "@/lib/plans";
import { STUDIO_PLANS, isStudioConnected, listControlStudios } from "@/lib/products/studio";
import { createAdminClient } from "@/lib/supabase/admin";
import { TRIAL_GRACE_DAYS, trialInfo } from "@/lib/trial";
import { isErpConnected } from "@/lib/erp/client";
import { ERP_PLANS, listErpBusinesses } from "@/lib/erp/data";
import { getPriceList } from "@/lib/prices";

/**
 * Every free trial across VELTY apps, for the control panel's Trials board and
 * Overview. Same rule everywhere: 14 days free, 7 days of grace, then locked
 * (VELTY Care 022) or suspended (VELTYStudio 015).
 */

export type TrialRow = {
  product: "VELTY Care" | "VELTYStudio" | "VELTY ERP";
  id: string;
  name: string;
  address: string;
  href: string;
  packageName: string;
  monthlyPhp: number;
  endsAt: Date;
  state: "running" | "grace" | "ended";
  /** Days left in the current state (trial or grace); 0 when ended. */
  daysLeft: number;
};

/** A free trial that became a paying account. */
export type ConvertedRow = {
  product: "VELTY Care" | "VELTYStudio";
  id: string;
  name: string;
  href: string;
  packageName: string;
  monthlyPhp: number;
  /** When it was converted; null when the app does not record it (VELTYStudio). */
  convertedAt: Date | null;
};

export type TrialsResult = {
  rows: TrialRow[];
  converted: ConvertedRow[];
  studioError: string | null;
  erpError?: string | null;
};

/** How far back the board looks for VELTY Care conversions. */
export const CONVERTED_LOOKBACK_DAYS = 90;

const DAY_MS = 86_400_000;

function studioState(endsAt: Date, now: Date): Pick<TrialRow, "state" | "daysLeft"> {
  const left = endsAt.getTime() - now.getTime();
  if (left > 0) return { state: "running", daysLeft: Math.ceil(left / DAY_MS) };
  const graceLeft = left + TRIAL_GRACE_DAYS * DAY_MS;
  if (graceLeft > 0) return { state: "grace", daysLeft: Math.ceil(graceLeft / DAY_MS) };
  return { state: "ended", daysLeft: 0 };
}

const ORDER = { grace: 0, running: 1, ended: 2 } as const;

export async function listAllTrials(admin: PlatformAdmin, now: Date): Promise<TrialsResult> {
  const [clinics, studios, erp, clinicConversions, prices] = await Promise.all([
    listClinics(admin, now),
    isStudioConnected() ? listControlStudios(admin) : Promise.resolve(null),
    isErpConnected() && admin.mode !== "demo" ? listErpBusinesses(admin) : Promise.resolve(null),
    listClinicConversions(admin, now),
    getPriceList(),
  ]);
  const rows: TrialRow[] = [];
  for (const clinic of clinics) {
    const info = trialInfo(clinic, now);
    if (info.state === "none") continue;
    rows.push({
      product: "VELTY Care",
      id: clinic.id,
      name: clinic.name,
      address: clinic.custom_domain ?? clinic.slug,
      href: `/admin/clinics/${clinic.id}`,
      packageName: `${clinic.plan_tier} · ${PLANS[clinic.plan_tier].name}`,
      monthlyPhp: prices.care[clinic.plan_tier].monthly,
      endsAt: info.endsAt,
      state: info.state,
      daysLeft: info.state === "ended" ? 0 : info.daysLeft,
    });
  }
  const converted: ConvertedRow[] = [];
  const clinicsById = new Map(clinics.map((clinic) => [clinic.id, clinic]));
  for (const conversion of clinicConversions) {
    const clinic = clinicsById.get(conversion.clinicId);
    if (!clinic || clinic.status === "trial") continue;
    converted.push({
      product: "VELTY Care",
      id: clinic.id,
      name: clinic.name,
      href: `/admin/clinics/${clinic.id}`,
      packageName: `${clinic.plan_tier} · ${PLANS[clinic.plan_tier].name}`,
      monthlyPhp: prices.care[clinic.plan_tier].monthly,
      convertedAt: conversion.at,
    });
  }
  if (studios?.ok) {
    for (const studio of studios.data) {
      if (!studio.trial_ends_at) {
        // A self-signup studio with no trial end has been marked as paid (VELTYStudio 015).
        if (studio.signup_source === "self" && studio.status !== "suspended") {
          converted.push({
            product: "VELTYStudio",
            id: studio.id,
            name: studio.name,
            href: `/admin/studios/${studio.id}`,
            packageName: `${studio.plan_tier} · ${STUDIO_PLANS[studio.plan_tier].name}`,
            monthlyPhp: prices.studio[studio.plan_tier].monthly,
            convertedAt: null,
          });
        }
        continue;
      }
      const endsAt = new Date(studio.trial_ends_at);
      if (Number.isNaN(endsAt.getTime())) continue;
      rows.push({
        product: "VELTYStudio",
        id: studio.id,
        name: studio.name,
        address: studio.custom_domain ?? studio.slug,
        href: `/admin/studios/${studio.id}`,
        packageName: `${studio.plan_tier} · ${STUDIO_PLANS[studio.plan_tier].name}`,
        monthlyPhp: prices.studio[studio.plan_tier].monthly,
        endsAt,
        // Suspended during a trial means paused: website and booking are off.
        ...(studio.status === "suspended" ? { state: "ended" as const, daysLeft: 0 } : studioState(endsAt, now)),
      });
    }
  }
  if (erp?.ok) {
    for (const business of erp.data) {
      // Trials only: a business that has paid once shows on its own page, not here.
      if (business.legacy || business.paidUntil || !business.trialEndsAt || business.status !== "trial") continue;
      const endsAt = new Date(business.trialEndsAt);
      if (Number.isNaN(endsAt.getTime())) continue;
      const plan = ERP_PLANS[business.plan];
      rows.push({
        product: "VELTY ERP",
        id: business.id,
        name: business.name,
        address: business.ownerEmail ?? business.slug ?? "",
        href: `/admin/erp/${business.id}`,
        packageName: plan?.name ?? business.plan,
        monthlyPhp: prices.erp[business.plan]?.monthly ?? plan?.monthlyPhp ?? 0,
        endsAt,
        ...studioState(endsAt, now),
      });
    }
  }
  rows.sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.daysLeft - b.daysLeft || a.name.localeCompare(b.name));
  converted.sort(
    (a, b) => (b.convertedAt?.getTime() ?? 0) - (a.convertedAt?.getTime() ?? 0) || a.name.localeCompare(b.name),
  );
  return {
    rows,
    converted,
    studioError: studios && !studios.ok ? studios.message : null,
    erpError: erp && !erp.ok ? erp.message : null,
  };
}

/** VELTY Care trials converted to paid (audit action admin.trial_converted, data.ts convertTrial). */
async function listClinicConversions(admin: PlatformAdmin, now: Date): Promise<{ clinicId: string; at: Date }[]> {
  if (admin.mode === "demo") return [];
  const since = new Date(now.getTime() - CONVERTED_LOOKBACK_DAYS * DAY_MS).toISOString();
  const { data, error } = await createAdminClient()
    .from("audit_logs")
    .select("clinic_id, created_at")
    .eq("action", "admin.trial_converted")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    console.error("trial conversions:", error.message);
    return [];
  }
  const latest = new Map<string, Date>();
  for (const row of data ?? []) {
    if (!latest.has(row.clinic_id)) latest.set(row.clinic_id, new Date(row.created_at));
  }
  return [...latest].map(([clinicId, at]) => ({ clinicId, at }));
}
