import "server-only";

import JSZip from "jszip";

import { ALLOWED_MIME } from "@/lib/records/rules";
import type { StaffContext } from "@/lib/staff/context";
import { readRecordFile, type PatientChart } from "@/lib/staff/data";
import { renderChartSummary } from "./pdf";

/**
 * One-click RA 10173 export of a patient's chart:
 *   summary.pdf    details, visits, every written note, list of files
 *   files/…        each attached PDF or image, named by date, type and id
 *   manifest.json  what is inside, with SHA-256 checksums
 *   README.txt
 * File names never contain the patient's name.
 */

/** Stop before a serverless function runs out of memory. */
export const MAX_EXPORT_BYTES = 750 * 1024 * 1024;

export type ExportResult = {
  bytes: Uint8Array;
  fileName: string;
  fileCount: number;
  missing: number;
  noteCount: number;
};

export class ExportTooLargeError extends Error {}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return Buffer.from(digest).toString("hex");
}

function day(iso: string): string {
  return iso.slice(0, 10);
}

export function exportFileName(patientId: string, now: Date): string {
  return `patient-${patientId.slice(0, 8)}-records-${now.toISOString().slice(0, 10)}.zip`;
}

export async function buildPatientZip(
  ctx: StaffContext,
  chart: PatientChart,
  generatedBy: string,
  now: Date,
): Promise<ExportResult> {
  const zip = new JSZip();
  const manifest: {
    path: string;
    record_id: string;
    record_type: string;
    title: string;
    created_at: string;
    bytes: number;
    sha256: string;
  }[] = [];
  const inZip = new Map<string, string>();
  let total = 0;
  let missing = 0;

  // One at a time keeps memory flat for charts with many large scans.
  for (const record of chart.records) {
    if (!record.storage_path) continue;
    const bytes = await readRecordFile(ctx, record.storage_path, now);
    if (!bytes) {
      missing += 1;
      continue;
    }
    total += bytes.byteLength;
    if (total > MAX_EXPORT_BYTES) throw new ExportTooLargeError("export_too_large");
    const ext = (record.mime_type && ALLOWED_MIME[record.mime_type]) || record.storage_path.split(".").pop() || "bin";
    const path = `files/${day(record.created_at)}-${record.record_type}-${record.id.slice(0, 8)}.${ext}`;
    // PDFs and images are already compressed: store them as they are.
    zip.file(path, bytes, { compression: "STORE", date: new Date(record.created_at) });
    inZip.set(record.id, path);
    manifest.push({
      path,
      record_id: record.id,
      record_type: record.record_type,
      title: record.title,
      created_at: record.created_at,
      bytes: bytes.byteLength,
      sha256: await sha256(bytes),
    });
  }

  const summary = await renderChartSummary({
    clinic: {
      name: ctx.clinic.name,
      address: ctx.theme.address,
      phone: ctx.theme.phone,
      email: ctx.theme.email,
    },
    patient: chart.patient,
    appointments: chart.appointments,
    records: chart.records,
    filesInZip: inZip,
    generatedAt: now,
    generatedBy,
  });
  zip.file("summary.pdf", summary, { compression: "STORE", date: now });

  const noteCount = chart.records.filter((record) => record.clinical_notes).length;
  zip.file(
    "manifest.json",
    JSON.stringify(
      {
        format: "clinicsuite-patient-export/1",
        generated_at: now.toISOString(),
        clinic: { id: ctx.clinic.id, name: ctx.clinic.name },
        patient_id: chart.patient.id,
        visits: chart.appointments.length,
        notes: noteCount,
        files: manifest,
        files_missing: missing,
      },
      null,
      2,
    ),
    { date: now },
  );
  zip.file(
    "README.txt",
    [
      `Patient record export from ${ctx.clinic.name}`,
      `Generated ${now.toISOString()} by ${generatedBy}.`,
      "",
      "summary.pdf    Patient details, visits, written notes and a list of files.",
      "files/         Lab results, imaging and other uploaded documents.",
      "manifest.json  Machine-readable list of files with SHA-256 checksums.",
      "",
      "This archive contains sensitive personal information protected by the",
      "Philippine Data Privacy Act of 2012 (RA 10173). Store and share it securely.",
      "",
    ].join("\r\n"),
    { date: now },
  );

  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return {
    bytes,
    fileName: exportFileName(chart.patient.id, now),
    fileCount: manifest.length,
    missing,
    noteCount,
  };
}
