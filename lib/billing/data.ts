import "server-only";

import type { HmoClaimStatus, PaymentMethod, VisitBillRow } from "@/types/database";
import {
  demoBillPatientNames,
  demoBills,
  demoRecordBill,
  demoSetClaims,
  demoSetVatRegistered,
  demoVoidBill,
} from "@/lib/demo/billing-store";
import { DemoError } from "@/lib/demo/staff-store";
import { DemoRegistryError } from "@/lib/demo/clinic-registry";
import { ADDONS } from "@/lib/plans";
import type { StaffContext } from "@/lib/staff/context";
import { createClient } from "@/lib/supabase/server";
import { billMatches, type BillFilter, type BillListItem } from "./types";

/**
 * Billing add-on data access: Supabase as the signed-in user (RLS + the 009
 * functions) or the demo store. Every role in the clinic may bill.
 */

/** Billing: paid add-on on any package (ADDONS.billing.includedIn lists packages that include it). */
export function hasBillingAddon(ctx: StaffContext): boolean {
  return ADDONS.billing.includedIn.includes(ctx.clinic.plan_tier) || ctx.clinic.billing_addon_enabled;
}

export type BillResult<T = undefined> = { ok: true; value: T } | { ok: false; reason: string };

function reasonOf(error: { message?: string } | null | undefined): string {
  const message = error?.message ?? "unknown";
  return /^[a-z_]+$/.test(message) ? message : "unknown";
}

function demoReason(error: unknown): string {
  return error instanceof DemoError || error instanceof DemoRegistryError ? error.message : "unknown";
}

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase is not configured");
  return supabase;
}

/** Bills created in [start, end) (UTC ISO bounds of Manila days), newest first. */
export async function listBills(
  ctx: StaffContext,
  bounds: { start: string; end: string },
  filter: BillFilter,
  hmo: string | null,
  now: Date,
): Promise<BillListItem[]> {
  let rows: VisitBillRow[];
  let names: Map<string, string>;
  if (ctx.mode === "demo") {
    rows = demoBills(ctx.clinic.id, now).filter((b) => b.created_at >= bounds.start && b.created_at < bounds.end);
    names = demoBillPatientNames(ctx.clinic.id, now);
  } else {
    const supabase = await db();
    const { data, error } = await supabase
      .from("visit_bills")
      .select("*")
      .eq("clinic_id", ctx.clinic.id)
      .gte("created_at", bounds.start)
      .lt("created_at", bounds.end)
      .order("created_at", { ascending: false })
      .limit(5000);
    if (error) throw new Error(`visit_bills: ${error.message}`);
    rows = data ?? [];
    const ids = [...new Set(rows.map((r) => r.patient_id))];
    names = new Map();
    for (let i = 0; i < ids.length; i += 200) {
      const { data: patients } = await supabase.from("patients").select("id, full_name").in("id", ids.slice(i, i + 200));
      for (const p of patients ?? []) names.set(p.id, p.full_name);
    }
  }
  return rows
    .filter((b) => (hmo ? b.hmo_provider === hmo : true))
    .filter((b) => billMatches(b, filter))
    .map((b) => ({ ...b, patient_name: names.get(b.patient_id) ?? "Patient" }));
}

/** The appointment's bills (live first, then voided). */
export async function billsForAppointment(ctx: StaffContext, appointmentId: string, now: Date): Promise<VisitBillRow[]> {
  if (ctx.mode === "demo") return demoBills(ctx.clinic.id, now).filter((b) => b.appointment_id === appointmentId);
  const supabase = await db();
  const { data } = await supabase
    .from("visit_bills")
    .select("*")
    .eq("clinic_id", ctx.clinic.id)
    .eq("appointment_id", appointmentId)
    .order("created_at", { ascending: false });
  return data ?? [];
}

export type BillInput = {
  appointmentId: string;
  gross: number;
  method: PaymentMethod;
  paid: number | null;
  orNumber: string | null;
  hmoProvider: string | null;
  hmoLoa: string | null;
  hmoCovered: number;
  seniorPwdId: string | null;
};

export async function recordBill(ctx: StaffContext, input: BillInput, now: Date): Promise<BillResult<VisitBillRow>> {
  if (!hasBillingAddon(ctx)) return { ok: false, reason: "addon_required" };
  if (ctx.mode === "demo") {
    try {
      return { ok: true, value: demoRecordBill(ctx.clinic.id, input, now) };
    } catch (error) {
      return { ok: false, reason: demoReason(error) };
    }
  }
  const supabase = await db();
  const { data, error } = await supabase.rpc("record_visit_bill", {
    p_appointment_id: input.appointmentId,
    p_gross_php: input.gross,
    p_payment_method: input.method,
    p_paid_php: input.paid,
    p_or_number: input.orNumber,
    p_hmo_provider: input.hmoProvider,
    p_hmo_loa_code: input.hmoLoa,
    p_hmo_covered_php: input.hmoCovered,
    p_senior_pwd_id: input.seniorPwdId,
  });
  if (error || !data) return { ok: false, reason: reasonOf(error) };
  return { ok: true, value: data };
}

export async function voidBill(ctx: StaffContext, billId: string, reason: string, now: Date): Promise<BillResult<VisitBillRow>> {
  if (!hasBillingAddon(ctx)) return { ok: false, reason: "addon_required" };
  if (ctx.mode === "demo") {
    try {
      return { ok: true, value: demoVoidBill(ctx.clinic.id, billId, reason, now) };
    } catch (error) {
      return { ok: false, reason: demoReason(error) };
    }
  }
  const supabase = await db();
  const { data, error } = await supabase.rpc("void_visit_bill", { p_bill_id: billId, p_reason: reason });
  if (error || !data) return { ok: false, reason: reasonOf(error) };
  return { ok: true, value: data };
}

export async function setClaimStatus(
  ctx: StaffContext,
  ids: string[],
  status: HmoClaimStatus,
  on: string,
  now: Date,
): Promise<BillResult<number>> {
  if (!hasBillingAddon(ctx)) return { ok: false, reason: "addon_required" };
  if (ctx.mode === "demo") return { ok: true, value: demoSetClaims(ctx.clinic.id, ids, status, on, now) };
  const supabase = await db();
  const { data, error } = await supabase.rpc("set_hmo_claim_status", {
    p_clinic_id: ctx.clinic.id,
    p_bill_ids: ids,
    p_status: status,
    p_on: on,
  });
  if (error) return { ok: false, reason: reasonOf(error) };
  return { ok: true, value: data ?? 0 };
}

export async function setVatRegistered(ctx: StaffContext, enabled: boolean, now: Date): Promise<BillResult> {
  if (ctx.role !== "owner") return { ok: false, reason: "forbidden" };
  if (ctx.mode === "demo") {
    try {
      demoSetVatRegistered(ctx.clinic.id, enabled, now);
      return { ok: true, value: undefined };
    } catch (error) {
      return { ok: false, reason: demoReason(error) };
    }
  }
  const supabase = await db();
  const { error } = await supabase.rpc("set_billing_vat_registered", { p_clinic_id: ctx.clinic.id, p_enabled: enabled });
  return error ? { ok: false, reason: reasonOf(error) } : { ok: true, value: undefined };
}

export const BILL_ERRORS: Record<string, string> = {
  addon_required: "Billing isn't turned on for this clinic.",
  not_found: "That visit or bill wasn't found.",
  invalid_status: "Only visits that are waiting, in consult or done can be billed.",
  invalid_amount: "Enter a fee between ₱0 and ₱1,000,000.",
  invalid_hmo_amount: "The HMO amount can't be more than the fee.",
  hmo_provider_required: "Pick the HMO that covers this visit.",
  invalid_method: "Pick how the patient paid.",
  invalid_paid: "Amount paid can't be more than what the patient owes.",
  invalid_text: "One of the text fields is too long.",
  already_billed: "This visit already has a bill. Void it first to rebill.",
  already_voided: "This bill was already voided.",
  invalid_reason: "Give a short reason for voiding (3 to 200 characters).",
  invalid_selection: "Tick at least one HMO bill.",
  forbidden: "Only the clinic owner can change this.",
};

export function billError(reason: string): string {
  return BILL_ERRORS[reason] ?? "Something went wrong. Please try again.";
}
