import "server-only";

import type { HmoClaimStatus, PaymentMethod, VisitBillRow } from "@/types/database";
import { computeBill } from "@/lib/billing/compute";
import { getManilaDayRange } from "@/lib/time";
import { demoClinicById, demoUpdateClinic } from "./clinic-registry";
import { DemoError, demoAppointment, demoLogAudit, demoSearchPatients } from "./staff-store";

/**
 * Demo stand-in for visit_bills (009). Same rules as the SQL functions.
 * Resets each Manila day with the rest of the demo store. Earlier bills are
 * generated so the log and HMO claims have something to show.
 */

type BillStore = { day: string; bills: Map<string, VisitBillRow[]> };
const KEY = "__clinicSuiteDemoBillStore";
const g = globalThis as unknown as Record<string, BillStore | undefined>;

let counter = 0;
function billId(): string {
  counter += 1;
  return `d7000000-0000-4000-8000-${(Date.now().toString(16) + counter.toString(16).padStart(5, "0")).slice(-12)}`;
}

function clinicBills(clinicId: string, now: Date): VisitBillRow[] {
  const day = getManilaDayRange(now).start;
  let s = g[KEY];
  if (!s || s.day !== day) {
    s = { day, bills: new Map() };
    g[KEY] = s;
  }
  let list = s.bills.get(clinicId);
  if (!list) {
    list = seedBills(clinicId, now);
    s.bills.set(clinicId, list);
  }
  return list;
}

const SEED_HMOS = ["Maxicare", "Intellicare", "MediCard"];

function seedBills(clinicId: string, now: Date): VisitBillRow[] {
  const patients = demoSearchPatients(clinicId, "", now);
  if (!patients.length) return [];
  const bills: VisitBillRow[] = [];
  const dayStart = new Date(getManilaDayRange(now).start).getTime();
  for (let i = 0; i < 24; i++) {
    const patient = patients[(i * 7) % patients.length];
    const daysAgo = 1 + Math.floor((i * 29) / 24);
    const at = new Date(dayStart - daysAgo * 86400000 + (9 + (i % 8)) * 3600000);
    const gross = [600, 800, 1000, 1200, 1500][i % 5];
    const hmo = i % 3 === 0 ? SEED_HMOS[i % SEED_HMOS.length] : null;
    const covered = hmo ? Math.min(gross, 800) : 0;
    const senior = patient.senior_pwd_id;
    const math = computeBill(gross, covered, !!senior, false);
    const unpaid = i === 5 || i === 11;
    const claim: HmoClaimStatus | null = hmo ? (daysAgo > 20 ? "paid" : daysAgo > 8 ? "submitted" : "pending") : null;
    const method: PaymentMethod = unpaid ? "unpaid" : hmo ? (math.due > 0 ? "mixed" : "hmo") : i % 2 ? "ewallet" : "cash";
    bills.push({
      id: billId(),
      clinic_id: clinicId,
      appointment_id: `d7100000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      patient_id: patient.id,
      gross_php: gross,
      hmo_provider: hmo,
      hmo_loa_code: hmo ? `LOA-${24000 + i * 13}` : null,
      hmo_covered_php: covered,
      senior_pwd_id: senior,
      vat_exempt_php: math.vatExempt,
      discount_php: math.discount,
      patient_due_php: math.due,
      paid_php: unpaid ? 0 : math.due,
      payment_method: method,
      or_number: unpaid ? null : `OR-${String(5000 + i)}`,
      hmo_claim_status: claim,
      hmo_submitted_on: claim && claim !== "pending" ? new Date(at.getTime() + 3 * 86400000).toISOString().slice(0, 10) : null,
      hmo_settled_on: claim === "paid" ? new Date(at.getTime() + 15 * 86400000).toISOString().slice(0, 10) : null,
      voided_at: null,
      void_reason: null,
      voided_by: null,
      created_by: null,
      created_at: at.toISOString(),
    });
  }
  return bills;
}

export function demoBills(clinicId: string, now: Date): VisitBillRow[] {
  return [...clinicBills(clinicId, now)].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function demoBillPatientNames(clinicId: string, now: Date): Map<string, string> {
  return new Map(demoSearchPatients(clinicId, "", now).map((p) => [p.id, p.full_name]));
}

export type DemoBillInput = {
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

export function demoRecordBill(clinicId: string, input: DemoBillInput, now: Date): VisitBillRow {
  const visit = demoAppointment(clinicId, input.appointmentId, now);
  if (!visit) throw new DemoError("not_found");
  const appt = visit.appointment;
  if (!["waiting", "in_consult", "completed"].includes(appt.status)) throw new DemoError("invalid_status");
  if (input.hmoCovered < 0 || input.hmoCovered > input.gross) throw new DemoError("invalid_hmo_amount");
  if (input.hmoCovered > 0 && !input.hmoProvider) throw new DemoError("hmo_provider_required");
  const list = clinicBills(clinicId, now);
  if (list.some((b) => b.appointment_id === appt.id && !b.voided_at)) throw new DemoError("already_billed");

  const senior = input.seniorPwdId || visit.patient.senior_pwd_id || null;
  const vat = demoClinicById(clinicId)?.billing_vat_registered ?? false;
  const math = computeBill(input.gross, input.hmoCovered, !!senior, vat);
  const paid = input.method === "unpaid" ? 0 : (input.paid ?? math.due);
  if (paid < 0 || paid > math.due) throw new DemoError("invalid_paid");

  const bill: VisitBillRow = {
    id: billId(),
    clinic_id: clinicId,
    appointment_id: appt.id,
    patient_id: appt.patient_id,
    gross_php: input.gross,
    hmo_provider: input.hmoProvider,
    hmo_loa_code: input.hmoLoa,
    hmo_covered_php: input.hmoCovered,
    senior_pwd_id: senior,
    vat_exempt_php: math.vatExempt,
    discount_php: math.discount,
    patient_due_php: math.due,
    paid_php: paid,
    payment_method: input.method,
    or_number: input.orNumber,
    hmo_claim_status: input.hmoCovered > 0 ? "pending" : null,
    hmo_submitted_on: null,
    hmo_settled_on: null,
    voided_at: null,
    void_reason: null,
    voided_by: null,
    created_by: null,
    created_at: now.toISOString(),
  };
  list.push(bill);
  appt.fee_php = input.hmoCovered + math.due;
  // 016: a fully paid bill marks the visit paid (releases held documents).
  if (input.method !== "unpaid" && paid >= math.due) appt.is_paid = true;
  if (input.hmoProvider) appt.hmo_provider = input.hmoProvider;
  demoLogAudit(clinicId, "billing.recorded", "appointments", appt.id, { bill_id: bill.id, gross_php: input.gross, discount_php: math.discount }, now);
  return bill;
}

export function demoVoidBill(clinicId: string, billIdValue: string, reason: string, now: Date): VisitBillRow {
  const bill = clinicBills(clinicId, now).find((b) => b.id === billIdValue);
  if (!bill) throw new DemoError("not_found");
  if (bill.voided_at) throw new DemoError("already_voided");
  bill.voided_at = now.toISOString();
  bill.void_reason = reason;
  const visit = demoAppointment(clinicId, bill.appointment_id, now);
  if (visit) visit.appointment.fee_php = null;
  demoLogAudit(clinicId, "billing.voided", "appointments", bill.appointment_id, { bill_id: bill.id }, now);
  return bill;
}

export function demoSetClaims(clinicId: string, ids: string[], status: HmoClaimStatus, on: string, now: Date): number {
  let count = 0;
  for (const bill of clinicBills(clinicId, now)) {
    if (!ids.includes(bill.id) || bill.voided_at || !bill.hmo_claim_status) continue;
    bill.hmo_claim_status = status;
    bill.hmo_submitted_on = status === "pending" ? null : status === "submitted" ? on : (bill.hmo_submitted_on ?? on);
    bill.hmo_settled_on = status === "paid" || status === "denied" ? on : null;
    count += 1;
  }
  if (count) demoLogAudit(clinicId, "billing.claims_updated", "clinics", clinicId, { status, count, on }, now);
  return count;
}

export function demoSetVatRegistered(clinicId: string, enabled: boolean, now: Date) {
  demoUpdateClinic(clinicId, { billing_vat_registered: enabled });
  demoLogAudit(clinicId, "billing.vat_setting_changed", "clinics", clinicId, { vat_registered: enabled }, now);
}
