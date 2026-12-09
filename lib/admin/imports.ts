import "server-only";

import { demoReceiveStock } from "@/lib/demo/dispensary-store";
import { demoClinicById } from "@/lib/demo/clinic-registry";
import { DemoError, demoImportPatients } from "@/lib/demo/staff-store";
import { manilaToday } from "@/lib/dispensary/rules";
import {
  checkMedicineRow,
  checkPatientRow,
  IMPORT_LIMITS,
  type ImportKind,
  type ImportReport,
  type MedicineImportRow,
  type PatientImportRow,
} from "@/lib/import/rules";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/database";
import type { PlatformAdmin } from "./auth";

/**
 * Done-For-You CSV imports into one clinic (020): patients from paper records
 * and the dispensary's opening stock and prices. A dry run first, then the
 * import. Supabase: admin_import_* (service role, audited). Demo: the
 * in-memory stores, with the same row rules.
 */

export type ImportResult = { ok: true; report: ImportReport } | { ok: false; message: string };

const ERRORS: Record<string, string> = {
  addon_required: "Turn on the Dispensary add-on for this clinic before importing medicines.",
  invalid_rows: "The file has no rows, or too many.",
  not_found: "Clinic not found.",
};

export async function runImport(
  admin: PlatformAdmin,
  clinicId: string,
  kind: ImportKind,
  rows: Record<string, string>[],
  dryRun: boolean,
  now: Date,
): Promise<ImportResult> {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > IMPORT_LIMITS[kind]) return { ok: false, message: ERRORS.invalid_rows };
  // Only known keys, as text, go to the database.
  const clean = rows.map((row) =>
    Object.fromEntries(Object.entries(row ?? {}).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, v.slice(0, 2000)])),
  );

  if (admin.mode === "demo") return demoImport(clinicId, kind, clean, dryRun, now);

  const fn = kind === "patients" ? "admin_import_patients" : "admin_import_medicines";
  const { data, error } = await createAdminClient().rpc(fn, {
    p_clinic_id: clinicId,
    p_rows: clean as Json,
    p_dry_run: dryRun,
    p_actor: admin.userId,
  });
  if (error || !data) {
    const code = Object.keys(ERRORS).find((key) => error?.message.includes(key));
    return { ok: false, message: code ? ERRORS[code] : "The import could not run. Please try again." };
  }
  const report = data as { dry_run: boolean; rows: number; inserted: number; skipped: number; errors: { row: number; error: string }[] };
  return {
    ok: true,
    report: { dryRun: report.dry_run, rows: report.rows, inserted: report.inserted, skipped: report.skipped, errors: report.errors },
  };
}

function demoImport(
  clinicId: string,
  kind: ImportKind,
  rows: Record<string, string>[],
  dryRun: boolean,
  now: Date,
): ImportResult {
  const clinic = demoClinicById(clinicId);
  if (!clinic) return { ok: false, message: ERRORS.not_found };
  if (kind === "medicines" && !clinic.has_dispensary) return { ok: false, message: ERRORS.addon_required };
  const today = manilaToday(now);
  const errors: { row: number; error: string }[] = [];
  const valid: (PatientImportRow | MedicineImportRow)[] = [];
  rows.forEach((row, i) => {
    const checked = kind === "patients" ? checkPatientRow(row, today) : checkMedicineRow(row, today);
    if (checked.ok) valid.push(checked.value);
    else errors.push({ row: i + 1, error: checked.error });
  });
  if (kind === "patients") {
    const { inserted, skipped } = demoImportPatients(clinicId, valid as PatientImportRow[], dryRun, now);
    return { ok: true, report: { dryRun, rows: rows.length, inserted, skipped, errors } };
  }
  if (!dryRun) {
    try {
      for (const row of valid as MedicineImportRow[]) demoReceiveStock(clinicId, row, now);
    } catch (error) {
      return { ok: false, message: error instanceof DemoError ? (ERRORS[error.message] ?? error.message) : "The import failed." };
    }
  }
  return { ok: true, report: { dryRun, rows: rows.length, inserted: valid.length, skipped: 0, errors } };
}
