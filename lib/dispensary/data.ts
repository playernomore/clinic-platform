import "server-only";

import type { DispensaryBatchRow, DispensaryDiscountType, DispensarySaleRow, PatientRow } from "@/types/database";
import { demoClinicById } from "@/lib/demo/clinic-registry";
import {
  demoAdjustStock,
  demoDispensary,
  demoDispense,
  demoOpenBox,
  demoReceiveStock,
} from "@/lib/demo/dispensary-store";
import { DemoError, demoPatient } from "@/lib/demo/staff-store";
import type { StaffContext } from "@/lib/staff/context";
import { createClient } from "@/lib/supabase/server";
import type { CartLine } from "./rules";

/**
 * Dispensary (018). Reads use the user's own client (RLS needs the add-on and
 * membership); writes go through the SECURITY DEFINER functions.
 */

export type DispensaryResult<T = null> = { ok: true; value: T } | { ok: false; message: string };

const ERRORS: Record<string, string> = {
  addon_required: "The In-Clinic Dispensary add-on is not active for this clinic.",
  forbidden: "That item is not in your clinic.",
  invalid_name: "Enter the medicine name.",
  invalid_expiry: "Enter an expiry date after today. Expired stock cannot be received.",
  invalid_quantity: "Check the number of boxes and tablets.",
  invalid_price: "Check the price per tablet.",
  no_boxes: "There are no sealed boxes left in this batch.",
  reason_required: "Say why the stock changed (for example: counted shelf, expired, damaged).",
  discount_id_required: "Enter the Senior Citizen or PWD ID number.",
  invalid_discount: "Choose a discount.",
  invalid_items: "Check the items and quantities.",
  duplicate_item: "Each medicine can be listed once. Change its quantity instead.",
};

function message(raw: string | undefined): string {
  const text = raw ?? "";
  const stock = /insufficient_stock:\s*(.+)$/.exec(text);
  if (stock) return `Not enough unexpired stock of ${stock[1].trim()}.`;
  const key = Object.keys(ERRORS).find((code) => text.includes(code));
  return key ? ERRORS[key] : "That could not be saved. Please try again.";
}

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase is not configured");
  return supabase;
}

export function hasDispensary(ctx: StaffContext): boolean {
  if (ctx.mode === "demo") return demoClinicById(ctx.clinic.id)?.has_dispensary ?? false;
  return ctx.clinic.has_dispensary;
}

export function vatRegistered(ctx: StaffContext): boolean {
  if (ctx.mode === "demo") return demoClinicById(ctx.clinic.id)?.billing_vat_registered ?? false;
  return ctx.clinic.billing_vat_registered;
}

export async function getDispensary(ctx: StaffContext, now: Date): Promise<{ batches: DispensaryBatchRow[]; sales: DispensarySaleRow[] }> {
  if (ctx.mode === "demo") {
    const data = demoDispensary(ctx.clinic.id, now);
    return { batches: data.batches, sales: data.sales.slice(0, 20) };
  }
  const supabase = await db();
  const [batches, sales] = await Promise.all([
    supabase.from("dispensary_batches").select("*").eq("clinic_id", ctx.clinic.id).order("medicine_name").order("expiry_date"),
    supabase
      .from("dispensary_sales")
      .select("*")
      .eq("clinic_id", ctx.clinic.id)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  return { batches: batches.data ?? [], sales: sales.data ?? [] };
}

export async function getSale(ctx: StaffContext, saleId: string, now: Date): Promise<DispensarySaleRow | null> {
  if (ctx.mode === "demo") return demoDispensary(ctx.clinic.id, now).sales.find((s) => s.id === saleId) ?? null;
  const { data } = await (await db()).from("dispensary_sales").select("*").eq("clinic_id", ctx.clinic.id).eq("id", saleId).maybeSingle();
  return data ?? null;
}

export async function getSalePatient(ctx: StaffContext, patientId: string | null, now: Date): Promise<PatientRow | null> {
  if (!patientId) return null;
  if (ctx.mode === "demo") return demoPatient(ctx.clinic.id, patientId, now)?.patient ?? null;
  const { data } = await (await db()).from("patients").select("*").eq("clinic_id", ctx.clinic.id).eq("id", patientId).maybeSingle();
  return data ?? null;
}

async function run<T>(ctx: StaffContext, demo: () => T, live: () => PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<DispensaryResult<T>> {
  if (ctx.mode === "demo") {
    try {
      return { ok: true, value: demo() };
    } catch (error) {
      return { ok: false, message: message(error instanceof DemoError ? error.message : undefined) };
    }
  }
  const { data, error } = await live();
  if (error || data == null) return { ok: false, message: message(error?.message) };
  return { ok: true, value: data };
}

export type ReceiveInput = {
  medicine: string;
  generic: string | null;
  lot: string | null;
  expiry: string;
  boxes: number;
  tabletsPerBox: number;
  price: number;
  vatExemptEligible: boolean;
};

export async function receiveStock(ctx: StaffContext, input: ReceiveInput, now: Date) {
  return run(
    ctx,
    () => demoReceiveStock(ctx.clinic.id, input, now),
    async () =>
      (await db()).rpc("dispensary_receive_stock", {
        p_clinic_id: ctx.clinic.id,
        p_medicine: input.medicine,
        p_generic: input.generic,
        p_lot: input.lot,
        p_expiry: input.expiry,
        p_boxes: input.boxes,
        p_tablets_per_box: input.tabletsPerBox,
        p_price_per_tablet: input.price,
        p_vat_exempt_eligible: input.vatExemptEligible,
      }),
  );
}

export async function openBox(ctx: StaffContext, batchId: string, now: Date) {
  return run(
    ctx,
    () => demoOpenBox(ctx.clinic.id, batchId, now),
    async () => (await db()).rpc("dispensary_open_box", { p_batch_id: batchId }),
  );
}

export async function adjustStock(ctx: StaffContext, batchId: string, boxes: number, loose: number, reason: string, now: Date) {
  return run(
    ctx,
    () => demoAdjustStock(ctx.clinic.id, batchId, boxes, loose, reason, now),
    async () => (await db()).rpc("dispensary_adjust_stock", { p_batch_id: batchId, p_boxes: boxes, p_loose: loose, p_reason: reason }),
  );
}

export type SaleInput = {
  items: CartLine[];
  discount: DispensaryDiscountType;
  discountId: string | null;
  patientId: string | null;
  appointmentId: string | null;
};

export async function dispense(ctx: StaffContext, input: SaleInput, now: Date) {
  return run(
    ctx,
    () => demoDispense(ctx.clinic.id, input, now),
    async () =>
      (await db()).rpc("dispense_sale", {
        p_clinic_id: ctx.clinic.id,
        p_items: input.items.map((item) => ({ medicine_name: item.name, quantity: item.quantity })),
        p_discount_type: input.discount,
        p_discount_id: input.discountId,
        p_patient_id: input.patientId,
        p_appointment_id: input.appointmentId,
      }),
  );
}
