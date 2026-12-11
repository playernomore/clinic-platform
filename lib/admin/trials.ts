import "server-only";

import type { PlatformAdmin } from "@/lib/admin/auth";
import { listClinics } from "@/lib/admin/data";
import { PLANS } from "@/lib/plans";
import { STUDIO_PLANS, isStudioConnected, listControlStudios } from "@/lib/products/studio";
import { TRIAL_GRACE_DAYS, trialInfo } from "@/lib/trial";
import { isErpConnected } from "@/lib/erp/client";
import { ERP_PLANS, listErpBusinesses } from "@/lib/erp/data";

/**
 * Every free trial across VELTY apps, for the control panel's Trials board and
 * Overview. Same rule everywhere: 14 days free, 7 days of grace, then locked
 * (VELTYCare 022) or suspended (VELTYStudio 015).
 */

export type TrialRow = {
  product: "VELTYCare" | "VELTYStudio" | "VELTY ERP";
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

export type TrialsResult = { rows: TrialRow[]; studioError: string | null; erpError?: string | null };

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
  const [clinics, studios, erp] = await Promise.all([
    listClinics(admin, now),
    isStudioConnected() ? listControlStudios(admin) : Promise.resolve(null),
    isErpConnected() && admin.mode !== "demo" ? listErpBusinesses(admin) : Promise.resolve(null),
  ]);
  const rows: TrialRow[] = [];
  for (const clinic of clinics) {
    const info = trialInfo(clinic, now);
    if (info.state === "none") continue;
    rows.push({
      product: "VELTYCare",
      id: clinic.id,
      name: clinic.name,
      address: clinic.custom_domain ?? clinic.slug,
      href: `/admin/clinics/${clinic.id}`,
      packageName: `${clinic.plan_tier} · ${PLANS[clinic.plan_tier].name}`,
      monthlyPhp: PLANS[clinic.plan_tier].launchPricePhp,
      endsAt: info.endsAt,
      state: info.state,
      daysLeft: info.state === "ended" ? 0 : info.daysLeft,
    });
  }
  if (studios?.ok) {
    for (const studio of studios.data) {
      if (!studio.trial_ends_at || studio.status === "suspended") continue;
      const endsAt = new Date(studio.trial_ends_at);
      if (Number.isNaN(endsAt.getTime())) continue;
      rows.push({
        product: "VELTYStudio",
        id: studio.id,
        name: studio.name,
        address: studio.custom_domain ?? studio.slug,
        href: `/admin/studios/${studio.id}`,
        packageName: `${studio.plan_tier} · ${STUDIO_PLANS[studio.plan_tier].name}`,
        monthlyPhp: STUDIO_PLANS[studio.plan_tier].launchPricePhp,
        endsAt,
        ...studioState(endsAt, now),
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
        monthlyPhp: plan?.monthlyPhp ?? 0,
        endsAt,
        ...studioState(endsAt, now),
      });
    }
  }
  rows.sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.daysLeft - b.daysLeft || a.name.localeCompare(b.name));
  return { rows, studioError: studios && !studios.ok ? studios.message : null, erpError: erp && !erp.ok ? erp.message : null };
}
