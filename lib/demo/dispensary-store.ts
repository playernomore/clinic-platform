import "server-only";

import type { DispensaryBatchRow, DispensaryDiscountType, DispensarySaleRow, Json } from "@/types/database";
import { addDays, allocateFefo, manilaToday, saleMath, type CartLine } from "@/lib/dispensary/rules";
import { demoClinicById } from "./clinic-registry";
import { DemoError, demoLogAudit } from "./staff-store";

/** Demo stand-in for dispensary_batches / dispensary_sales (018). Same rules as the SQL functions. */

type State = { batches: DispensaryBatchRow[]; sales: DispensarySaleRow[] };
const KEY = "__clinicSuiteDemoDispensary";
const g = globalThis as unknown as Record<string, Map<string, State> | undefined>;

let counter = 0;
const id = (prefix: string) => `${prefix}-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

function seed(clinicId: string, now: Date): State {
  const today = manilaToday(now);
  const row = (
    name: string,
    generic: string | null,
    lot: string,
    days: number,
    boxes: number,
    perBox: number,
    loose: number,
    price: number,
    eligible = true,
  ): DispensaryBatchRow => ({
    id: id("d7000000"),
    clinic_id: clinicId,
    medicine_name: name,
    generic_name: generic,
    lot_number: lot,
    expiry_date: addDays(today, days),
    boxes_in_stock: boxes,
    tablets_per_box: perBox,
    loose_tablets: loose,
    price_per_tablet: price,
    is_vat_exempt_eligible: eligible,
    created_at: now.toISOString(),
  });
  return {
    batches: [
      row("Paracetamol 500mg", "Paracetamol", "PC-2311", 40, 1, 100, 12, 2.5),
      row("Paracetamol 500mg", "Paracetamol", "PC-2405", 420, 4, 100, 0, 2.75),
      row("Amoxicillin 500mg", "Amoxicillin", "AM-1188", 210, 3, 100, 30, 6.0),
      row("Cetirizine 10mg", "Cetirizine", "CT-0902", -5, 0, 10, 8, 4.0),
      row("Losartan 50mg", "Losartan potassium", "LS-7710", 300, 2, 30, 0, 12.0),
      row("Ascorbic Acid 500mg", "Vitamin C", "VC-3301", 150, 2, 100, 0, 1.5, false),
    ],
    sales: [],
  };
}

function state(clinicId: string, now: Date): State {
  const all = (g[KEY] ??= new Map());
  let s = all.get(clinicId);
  if (!s) {
    s = seed(clinicId, now);
    all.set(clinicId, s);
  }
  return s;
}

function guard(clinicId: string) {
  if (!demoClinicById(clinicId)?.has_dispensary) throw new DemoError("addon_required");
}

export function demoDispensary(clinicId: string, now: Date) {
  const s = state(clinicId, now);
  return { batches: s.batches, sales: [...s.sales].sort((a, b) => b.created_at.localeCompare(a.created_at)) };
}

export function demoReceiveStock(
  clinicId: string,
  input: {
    medicine: string;
    generic: string | null;
    lot: string | null;
    expiry: string;
    boxes: number;
    tabletsPerBox: number;
    price: number;
    vatExemptEligible: boolean;
  },
  now: Date,
): DispensaryBatchRow {
  guard(clinicId);
  const name = input.medicine.replace(/\s+/g, " ").trim();
  if (!name || name.length > 120) throw new DemoError("invalid_name");
  if (!input.expiry || input.expiry <= manilaToday(now)) throw new DemoError("invalid_expiry");
  if (input.boxes < 1 || input.boxes > 10000 || input.tabletsPerBox < 1 || input.tabletsPerBox > 10000) throw new DemoError("invalid_quantity");
  if (input.price < 0 || input.price > 100000) throw new DemoError("invalid_price");
  const batch: DispensaryBatchRow = {
    id: id("d7000000"),
    clinic_id: clinicId,
    medicine_name: name,
    generic_name: input.generic,
    lot_number: input.lot,
    expiry_date: input.expiry,
    boxes_in_stock: input.boxes,
    tablets_per_box: input.tabletsPerBox,
    loose_tablets: 0,
    price_per_tablet: Math.round(input.price * 100) / 100,
    is_vat_exempt_eligible: input.vatExemptEligible,
    created_at: now.toISOString(),
  };
  state(clinicId, now).batches.push(batch);
  demoLogAudit(clinicId, "dispensary.stock_received", "dispensary_batches", batch.id, { medicine: name, boxes: input.boxes }, now);
  return batch;
}

function findBatch(clinicId: string, batchId: string, now: Date) {
  guard(clinicId);
  const batch = state(clinicId, now).batches.find((b) => b.id === batchId);
  if (!batch) throw new DemoError("forbidden");
  return batch;
}

export function demoOpenBox(clinicId: string, batchId: string, now: Date) {
  const batch = findBatch(clinicId, batchId, now);
  if (batch.boxes_in_stock < 1) throw new DemoError("no_boxes");
  batch.boxes_in_stock -= 1;
  batch.loose_tablets += batch.tablets_per_box;
  demoLogAudit(clinicId, "dispensary.box_opened", "dispensary_batches", batch.id, { medicine: batch.medicine_name }, now);
  return batch;
}

export function demoAdjustStock(clinicId: string, batchId: string, boxes: number, loose: number, reason: string, now: Date) {
  const batch = findBatch(clinicId, batchId, now);
  if (boxes < 0 || boxes > 10000 || loose < 0 || loose > 1_000_000) throw new DemoError("invalid_quantity");
  if (!reason.trim()) throw new DemoError("reason_required");
  batch.boxes_in_stock = boxes;
  batch.loose_tablets = loose;
  demoLogAudit(clinicId, "dispensary.stock_adjusted", "dispensary_batches", batch.id, { medicine: batch.medicine_name, reason }, now);
  return batch;
}

export function demoDispense(
  clinicId: string,
  input: { items: CartLine[]; discount: DispensaryDiscountType; discountId: string | null; patientId: string | null; appointmentId: string | null },
  now: Date,
): DispensarySaleRow {
  guard(clinicId);
  if (input.discount !== "none" && !input.discountId) throw new DemoError("discount_id_required");
  if (!input.items.length || input.items.length > 30) throw new DemoError("invalid_items");
  const seen = new Set<string>();
  for (const item of input.items) {
    if (!item.name.trim() || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100000) throw new DemoError("invalid_items");
    if (seen.has(item.name.toLowerCase())) throw new DemoError("duplicate_item");
    seen.add(item.name.toLowerCase());
  }
  const s = state(clinicId, now);
  const today = manilaToday(now);
  const plans = input.items.map((item) => {
    const allocations = allocateFefo(s.batches, item.name.trim(), item.quantity, today);
    if (!allocations) throw new DemoError(`insufficient_stock: ${item.name}`);
    return { item, allocations };
  });
  // Deduct: loose first, opening boxes as needed (same as SQL).
  for (const { allocations } of plans) {
    for (const a of allocations) {
      const batch = s.batches.find((b) => b.id === a.batchId)!;
      while (batch.loose_tablets < a.quantity && batch.boxes_in_stock > 0) {
        batch.boxes_in_stock -= 1;
        batch.loose_tablets += batch.tablets_per_box;
      }
      batch.loose_tablets -= a.quantity;
    }
  }
  const vat = demoClinicById(clinicId)?.billing_vat_registered ?? false;
  const all = plans.flatMap((p) => p.allocations);
  const math = saleMath(all, input.discount, vat);
  const sale: DispensarySaleRow = {
    id: id("d8000000"),
    clinic_id: clinicId,
    patient_id: input.patientId,
    consultation_id: input.appointmentId,
    items: plans.map(({ item, allocations }) => ({
      medicine_name: item.name.trim(),
      quantity: item.quantity,
      amount: saleMath(allocations, "none", false).subtotal,
      batches: allocations.map((a) => ({ lot_number: a.lot, expiry_date: a.expiry, quantity: a.quantity, price_per_tablet: a.price })),
    })) as unknown as Json,
    subtotal: math.subtotal,
    discount_type: input.discount,
    discount_id: input.discountId,
    sale_number: s.sales.length + 1,
    vat_exempt_amount: math.vatExempt,
    discount_amount: math.discount,
    total_payable: math.total,
    created_by: null,
    created_at: now.toISOString(),
  };
  s.sales.push(sale);
  demoLogAudit(clinicId, "dispensary.sale_recorded", "dispensary_sales", sale.id, { total: sale.total_payable, discount_type: input.discount }, now);
  return sale;
}
