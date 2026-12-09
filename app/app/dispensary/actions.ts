"use server";

import type { DispensaryDiscountType } from "@/types/database";
import { adjustStock, dispense, openBox, receiveStock } from "@/lib/dispensary/data";
import { parsePeso } from "@/lib/billing/compute";
import { isUuid } from "@/lib/records/rules";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

export type DispensaryActionResult = { ok: boolean; message: string; saleId?: string };

const NO_ACCESS: DispensaryActionResult = { ok: false, message: "Sign in to your clinic first." };
const int = (value: unknown) => (typeof value === "number" && Number.isInteger(value) ? value : Number.NaN);

export async function receiveStockAction(input: {
  medicine: string;
  generic: string;
  lot: string;
  expiry: string;
  boxes: number;
  tabletsPerBox: number;
  price: string;
  vatExemptEligible: boolean;
}): Promise<DispensaryActionResult> {
  const ctx = await getStaffContext();
  if (!ctx) return NO_ACCESS;
  const price = parsePeso(input.price);
  if (price == null) return { ok: false, message: "Check the price per tablet." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.expiry ?? "")) return { ok: false, message: "Enter the expiry date." };
  const result = await receiveStock(
    ctx,
    {
      medicine: String(input.medicine ?? "").slice(0, 200),
      generic: String(input.generic ?? "").trim().slice(0, 120) || null,
      lot: String(input.lot ?? "").trim().slice(0, 60) || null,
      expiry: input.expiry,
      boxes: int(input.boxes),
      tabletsPerBox: int(input.tabletsPerBox),
      price,
      vatExemptEligible: input.vatExemptEligible !== false,
    },
    currentTime(),
  );
  return result.ok ? { ok: true, message: `${result.value.medicine_name} added to stock.` } : result;
}

export async function openBoxAction(input: { batchId: string }): Promise<DispensaryActionResult> {
  const ctx = await getStaffContext();
  if (!ctx || !isUuid(input.batchId)) return NO_ACCESS;
  const result = await openBox(ctx, input.batchId, currentTime());
  return result.ok ? { ok: true, message: `Opened a box of ${result.value.medicine_name}.` } : result;
}

export async function adjustStockAction(input: { batchId: string; boxes: number; loose: number; reason: string }): Promise<DispensaryActionResult> {
  const ctx = await getStaffContext();
  if (!ctx || !isUuid(input.batchId)) return NO_ACCESS;
  const result = await adjustStock(ctx, input.batchId, int(input.boxes), int(input.loose), String(input.reason ?? "").slice(0, 200), currentTime());
  return result.ok ? { ok: true, message: `Stock of ${result.value.medicine_name} updated.` } : result;
}

export async function dispenseAction(input: {
  items: { name: string; quantity: number }[];
  discount: string;
  discountId: string;
  patientId: string | null;
  appointmentId: string | null;
}): Promise<DispensaryActionResult> {
  const ctx = await getStaffContext();
  if (!ctx) return NO_ACCESS;
  const discount: DispensaryDiscountType = input.discount === "senior_citizen" || input.discount === "pwd" ? input.discount : "none";
  const items = Array.isArray(input.items)
    ? input.items.slice(0, 30).map((item) => ({ name: String(item?.name ?? "").slice(0, 120), quantity: int(item?.quantity) }))
    : [];
  const result = await dispense(
    ctx,
    {
      items,
      discount,
      discountId: discount === "none" ? null : String(input.discountId ?? "").trim().slice(0, 40) || null,
      patientId: input.patientId && isUuid(input.patientId) ? input.patientId : null,
      appointmentId: input.appointmentId && isUuid(input.appointmentId) ? input.appointmentId : null,
    },
    currentTime(),
  );
  return result.ok
    ? { ok: true, message: `Sale #${result.value.sale_number ?? ""} recorded.`, saleId: result.value.id }
    : result;
}
