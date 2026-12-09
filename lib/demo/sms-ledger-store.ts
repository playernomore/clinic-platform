import "server-only";

import type { SmsCreditLedgerRow, SmsCreditReason } from "@/types/database";
import { DEMO_STARTING_SMS_CREDITS, demoClinicById, demoClinicList, demoUpdateClinic } from "@/lib/demo/clinic-registry";

/**
 * In-memory twin of sms_credit_ledger and adjust_sms_credits() (019) for demo
 * mode. Demo bookings never send, so there are no spends here.
 */

const DEMO_SEED_AT = "2026-08-01T00:00:00.000Z";

type Store = { rows: SmsCreditLedgerRow[]; seeded: boolean };

const KEY = "__veltyDemoSmsLedger";
const holder = globalThis as unknown as Record<string, Store | undefined>;

function store(): Store {
  const s = (holder[KEY] ??= { rows: [], seeded: false });
  if (!s.seeded) {
    s.seeded = true;
    // Matches seed.sql: the starting balance of each demo clinic that has one.
    for (const clinic of demoClinicList()) {
      if (clinic.plan_tier === "C" && clinic.created_at === DEMO_SEED_AT) {
        s.rows.push(row(clinic.id, DEMO_STARTING_SMS_CREDITS, DEMO_STARTING_SMS_CREDITS, "starting_balance", "Demo starting balance", DEMO_SEED_AT));
      }
    }
  }
  return s;
}

function row(
  clinicId: string,
  delta: number,
  balanceAfter: number,
  reason: SmsCreditReason,
  note: string | null,
  at: string,
): SmsCreditLedgerRow {
  return {
    id: crypto.randomUUID(),
    clinic_id: clinicId,
    delta,
    balance_after: balanceAfter,
    reason,
    appointment_id: null,
    upgrade_id: null,
    note,
    created_at: at,
  };
}

export function demoSmsLedger(clinicId: string, limit = 50): SmsCreditLedgerRow[] {
  return store()
    .rows.filter((entry) => entry.clinic_id === clinicId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, limit);
}

/** Records a top-up that demoApplyUpgrade() already added to the balance. */
export function demoLogSmsTopUp(clinicId: string, credits: number, balanceAfter: number, now: Date) {
  store().rows.push(row(clinicId, credits, balanceAfter, "top_up", null, now.toISOString()));
}

export class DemoSmsCreditError extends Error {}

/** Same rules and error codes as adjust_sms_credits(). */
export function demoAdjustSmsCredits(clinicId: string, delta: number, note: string, now: Date): number {
  const clean = note.trim();
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100_000) throw new DemoSmsCreditError("invalid_delta");
  if (!clean || clean.length > 200) throw new DemoSmsCreditError("note_required");
  const clinic = demoClinicById(clinicId);
  if (!clinic) throw new DemoSmsCreditError("not_found");
  const balance = clinic.sms_credits_balance + delta;
  if (balance < 0) throw new DemoSmsCreditError("insufficient_balance");
  demoUpdateClinic(clinicId, { sms_credits_balance: balance });
  store().rows.push(row(clinicId, delta, balance, "adjustment", clean, now.toISOString()));
  return balance;
}
