import "server-only";

import type { ClinicAddonRow, ClinicUpgradeRequestRow, ClinicUpgradeRow, SalesInvoiceRow } from "@/types/database";
import {
  DemoUpgradeError,
  demoApplyUpgrade,
  demoClinicAddons,
  demoClinicUpgrades,
  demoDeclineRequest,
  demoRemoveAddon,
  demoUpgradeRequests,
} from "@/lib/demo/upgrade-store";
import { UPGRADE_CATALOG, type UpgradeCode } from "@/lib/plans";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PlatformAdmin } from "./auth";
import type { AdminResult } from "./data";
import { addonPrice } from "@/lib/prices";

/**
 * Add-ons and Done-For-You services for the control center. Supabase: every
 * apply goes through a paid invoice (sales_invoices + one line) and
 * pay_sales_invoice(), which calls apply_clinic_upgrade(), so revenue and the
 * clinic change are recorded together. Demo: the in-memory upgrade store.
 */

export type ClinicUpgradeSummary = {
  addons: ClinicAddonRow[];
  history: ClinicUpgradeRow[];
  requests: ClinicUpgradeRequestRow[];
  invoices: Pick<SalesInvoiceRow, "id" | "invoice_no" | "status" | "created_at" | "paid_at" | "payment_reference">[];
  monthlyAddonsPhp: number;
};

export const UPGRADE_ERRORS: Record<string, string> = {
  unknown_code: "That add-on or service is not in the catalog.",
  invalid_quantity: "Enter a quantity the clinic actually has.",
  not_found: "Clinic not found.",
  not_active: "That add-on is not active on this clinic.",
  seats_in_use: "The clinic is using that doctor seat. Deactivate a doctor first.",
  storage_in_use: "The clinic's files would no longer fit. They need to free up space first.",
  clinic_required: "Pick a clinic before marking this invoice paid.",
  not_payable: "Quotes and voided invoices can't be marked paid.",
};

export function upgradeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String(error.message) : "";
  const code = Object.keys(UPGRADE_ERRORS).find((key) => raw.includes(key));
  return code ? UPGRADE_ERRORS[code] : "Something went wrong. Please try again.";
}

export async function getClinicUpgrades(admin: PlatformAdmin, clinicId: string): Promise<ClinicUpgradeSummary> {
  if (admin.mode === "demo") {
    const addons = demoClinicAddons(clinicId);
    return {
      addons,
      history: demoClinicUpgrades(clinicId).slice(0, 30),
      requests: demoUpgradeRequests(clinicId).filter((row) => row.status === "open"),
      invoices: [],
      monthlyAddonsPhp: monthly(addons),
    };
  }
  const db = createAdminClient();
  const [addons, history, requests, invoices] = await Promise.all([
    db.from("clinic_addons").select("*").eq("clinic_id", clinicId).order("code"),
    db.from("clinic_upgrades").select("*").eq("clinic_id", clinicId).order("applied_at", { ascending: false }).limit(30),
    db.from("clinic_upgrade_requests").select("*").eq("clinic_id", clinicId).eq("status", "open").order("created_at", { ascending: false }),
    db
      .from("sales_invoices")
      .select("id, invoice_no, status, created_at, paid_at, payment_reference")
      .eq("clinic_id", clinicId)
      .order("created_at", { ascending: false })
      .limit(10),
  ]);
  const addonRows = (addons.data ?? []) as ClinicAddonRow[];
  return {
    addons: addonRows,
    history: (history.data ?? []) as ClinicUpgradeRow[],
    requests: (requests.data ?? []) as ClinicUpgradeRequestRow[],
    invoices: invoices.data ?? [],
    monthlyAddonsPhp: monthly(addonRows),
  };
}

/** All open owner requests, newest first, for the control center overview. */
export async function listOpenUpgradeRequests(admin: PlatformAdmin): Promise<ClinicUpgradeRequestRow[]> {
  if (admin.mode === "demo") return demoUpgradeRequests(null).filter((row) => row.status === "open");
  const { data } = await createAdminClient()
    .from("clinic_upgrade_requests")
    .select("*")
    .eq("status", "open")
    .order("created_at", { ascending: false })
    .limit(100);
  return (data ?? []) as ClinicUpgradeRequestRow[];
}

function monthly(addons: ClinicAddonRow[]): number {
  return addons.reduce((sum, row) => sum + Number(row.monthly_price_php) * row.quantity, 0);
}

/**
 * Records a paid invoice for the add-on or service and applies it. Use once
 * payment (GCash, bank transfer, cash) has been received.
 */
export async function applyUpgrade(
  admin: PlatformAdmin,
  input: { clinicId: string; clinicName: string; code: UpgradeCode; quantity: number; reference: string | null },
  now: Date,
): Promise<AdminResult> {
  const item = UPGRADE_CATALOG[input.code];
  const quantity = item.stackable ? input.quantity : 1;
  if (admin.mode === "demo") {
    try {
      demoApplyUpgrade(input.clinicId, input.code, quantity, admin.userId, now);
    } catch (error) {
      return { ok: false, message: error instanceof DemoUpgradeError ? (UPGRADE_ERRORS[error.message] ?? error.message) : "Something went wrong." };
    }
    return { ok: true, message: `${item.name} applied (demo: no invoice is recorded).` };
  }

  const db = createAdminClient();
  // The Control Panel price list (028), else the rate card in code.
  const unitPrice = (await addonPrice(item.code)) ?? item.pricePhp;
  const { data: invoice, error: invoiceError } = await db
    .from("sales_invoices")
    .insert({
      kind: "invoice",
      status: "sent",
      clinic_id: input.clinicId,
      bill_to_name: input.clinicName.slice(0, 160),
      created_by: admin.userId,
    })
    .select("id, invoice_no")
    .single();
  if (invoiceError || !invoice) return { ok: false, message: "The invoice could not be created." };

  const { error: lineError } = await db.from("sales_invoice_items").insert({
    invoice_id: invoice.id,
    code: item.code,
    description: item.name,
    billing_type: item.billingType,
    quantity,
    unit_price_php: unitPrice,
    apply_on_payment: true,
  });
  if (lineError) {
    await db.from("sales_invoices").delete().eq("id", invoice.id);
    return { ok: false, message: "The invoice line could not be saved." };
  }

  const { error } = await db.rpc("pay_sales_invoice", {
    p_invoice_id: invoice.id,
    p_reference: input.reference,
    p_actor: admin.userId,
  });
  if (error) {
    // Nothing was applied (one transaction): drop the unpaid invoice again.
    await db.from("sales_invoices").delete().eq("id", invoice.id).neq("status", "paid");
    return { ok: false, message: upgradeErrorMessage(error) };
  }
  return { ok: true, message: `${item.name} applied. Invoice ${invoice.invoice_no} recorded as paid.` };
}

export async function removeAddon(
  admin: PlatformAdmin,
  clinicId: string,
  code: UpgradeCode,
  quantity: number,
  now: Date,
): Promise<AdminResult> {
  const item = UPGRADE_CATALOG[code];
  if (admin.mode === "demo") {
    try {
      demoRemoveAddon(clinicId, code, quantity, admin.userId, now);
    } catch (error) {
      return { ok: false, message: error instanceof DemoUpgradeError ? (UPGRADE_ERRORS[error.message] ?? error.message) : "Something went wrong." };
    }
  } else {
    const { error } = await createAdminClient().rpc("remove_clinic_addon", {
      p_clinic_id: clinicId,
      p_code: code,
      p_quantity: quantity,
      p_actor: admin.userId,
    });
    if (error) return { ok: false, message: upgradeErrorMessage(error) };
  }
  return { ok: true, message: `${item.name} stopped. Stop billing it from next month.` };
}

export async function declineUpgradeRequest(admin: PlatformAdmin, requestId: string, now: Date): Promise<AdminResult> {
  if (admin.mode === "demo") {
    return demoDeclineRequest(requestId, now) ? { ok: true, message: "Request declined." } : { ok: false, message: "Request not found." };
  }
  const { data, error } = await createAdminClient()
    .from("clinic_upgrade_requests")
    .update({ status: "declined", resolved_at: now.toISOString() })
    .eq("id", requestId)
    .eq("status", "open")
    .select("id");
  if (error || !data?.length) return { ok: false, message: "Request not found." };
  return { ok: true, message: "Request declined." };
}
