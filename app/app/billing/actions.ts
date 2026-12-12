"use server";

import { revalidatePath } from "next/cache";
import QRCode from "qrcode";

import { parsePeso } from "@/lib/billing/compute";
import { billError, recordBill, setClaimStatus, setVatRegistered, voidBill } from "@/lib/billing/data";
import { PAYMENT_METHODS, peso } from "@/lib/billing/types";
import { createPayLink } from "@/lib/payments/online";
import { isUuid } from "@/lib/records/rules";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";
import type { HmoClaimStatus, PaymentMethod } from "@/types/database";

export type BillActionResult = { ok: true; message: string } | { ok: false; message: string };

const text = (v: FormDataEntryValue | null, max: number) => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s ? s.slice(0, max) : null;
};

export async function recordBillAction(appointmentId: string, form: FormData): Promise<BillActionResult> {
  if (!isUuid(appointmentId)) return { ok: false, message: billError("not_found") };
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, message: billError("not_found") };

  const gross = parsePeso(form.get("gross"));
  if (gross === null) return { ok: false, message: billError("invalid_amount") };
  const method = String(form.get("method") ?? "") as PaymentMethod;
  if (!PAYMENT_METHODS.some((m) => m.id === method)) return { ok: false, message: billError("invalid_method") };

  const hmoProvider = text(form.get("hmoProvider"), 80);
  const hmoRaw = form.get("hmoCovered");
  const hmoCovered = hmoProvider && typeof hmoRaw === "string" && hmoRaw.trim() ? parsePeso(hmoRaw) : 0;
  if (hmoCovered === null) return { ok: false, message: billError("invalid_hmo_amount") };
  const paidRaw = form.get("paid");
  const paid = typeof paidRaw === "string" && paidRaw.trim() ? parsePeso(paidRaw) : null;
  if (typeof paidRaw === "string" && paidRaw.trim() && paid === null) return { ok: false, message: billError("invalid_paid") };

  const result = await recordBill(
    ctx,
    {
      appointmentId,
      gross,
      method,
      paid,
      orNumber: text(form.get("orNumber"), 40),
      hmoProvider,
      hmoLoa: hmoProvider ? text(form.get("hmoLoa"), 60) : null,
      hmoCovered: hmoCovered ?? 0,
      seniorPwdId: text(form.get("seniorPwdId"), 40),
    },
    currentTime(),
  );
  if (!result.ok) return { ok: false, message: billError(result.reason) };
  revalidatePath("/app/billing");
  return { ok: true, message: "Bill saved." };
}

export async function voidBillAction(billId: string, reason: string): Promise<BillActionResult> {
  if (!isUuid(billId)) return { ok: false, message: billError("not_found") };
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, message: billError("not_found") };
  const clean = reason.replace(/\s+/g, " ").trim();
  if (clean.length < 3 || clean.length > 200) return { ok: false, message: billError("invalid_reason") };
  const result = await voidBill(ctx, billId, clean, currentTime());
  if (!result.ok) return { ok: false, message: billError(result.reason) };
  revalidatePath("/app/billing");
  return { ok: true, message: "Bill voided. You can bill the visit again." };
}

const CLAIM_STATUSES: HmoClaimStatus[] = ["pending", "submitted", "paid", "denied"];

export async function setClaimsAction(ids: string[], status: HmoClaimStatus, on: string): Promise<BillActionResult> {
  const clean = Array.isArray(ids) ? ids.filter(isUuid).slice(0, 500) : [];
  if (!clean.length) return { ok: false, message: billError("invalid_selection") };
  if (!CLAIM_STATUSES.includes(status)) return { ok: false, message: billError("invalid_status") };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || Number.isNaN(Date.parse(on))) return { ok: false, message: "Pick a valid date." };
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, message: billError("not_found") };
  const result = await setClaimStatus(ctx, clean, status, on, currentTime());
  if (!result.ok) return { ok: false, message: billError(result.reason) };
  revalidatePath("/app/billing");
  return { ok: true, message: `${result.value} HMO ${result.value === 1 ? "claim" : "claims"} updated.` };
}

export async function setVatAction(enabled: boolean): Promise<BillActionResult> {
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, message: billError("not_found") };
  const result = await setVatRegistered(ctx, enabled === true, currentTime());
  if (!result.ok) return { ok: false, message: billError(result.reason) };
  revalidatePath("/app/billing");
  return { ok: true, message: enabled ? "Saved: Senior/PWD bills now also remove the 12% VAT." : "Saved: clinic is not VAT-registered." };
}

export type PayLinkActionResult = { ok: true; url: string; qr: string; amount: string; test: boolean } | { ok: false; message: string };

/** 035: a "Pay online" link (PayMongo Checkout on the clinic's own account) for what is still due. */
export async function createPayLinkAction(billId: string): Promise<PayLinkActionResult> {
  if (!isUuid(billId)) return { ok: false, message: billError("not_found") };
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, message: billError("not_found") };
  const result = await createPayLink(ctx, billId);
  if (!result.ok) return result;
  const qr = await QRCode.toDataURL(result.url, { margin: 1, width: 240 });
  revalidatePath("/app/billing");
  return { ok: true, url: result.url, qr, amount: peso(result.amountPhp), test: result.mode === "test" };
}
