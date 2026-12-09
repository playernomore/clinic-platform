import "server-only";

import { anonClient } from "@/lib/booking/store";
import { demoClinicBySlug, demoMembers } from "@/lib/demo/clinic-registry";
import { demoFindCertificate } from "@/lib/demo/staff-store";

/**
 * Public medical certificate check (QR). Returns only what verify_medical_cert()
 * (015) returns: never the patient's name, diagnosis or note text.
 */

export type CertificateCheck =
  | { valid: false }
  | {
      valid: true;
      clinicName: string;
      doctorName: string | null;
      prcNumber: string | null;
      specialty: string | null;
      patientInitials: string;
      issuedOn: string;
      restDays: number | null;
    };

export const CERT_CODE_PATTERN = /^[A-Z0-9]{12}$/;

export function maskInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter((part) => part && !/^[\p{P}]+$/u.test(part))
    .map((part) => `${part[0].toUpperCase()}.`)
    .join(" ");
}

export async function verifyCertificate(slug: string, rawCode: string, now: Date): Promise<CertificateCheck> {
  const code = rawCode.trim().toUpperCase();
  if (!CERT_CODE_PATTERN.test(code)) return { valid: false };

  const supabase = anonClient();
  if (!supabase) {
    const clinic = demoClinicBySlug(slug);
    if (!clinic) return { valid: false };
    const found = demoFindCertificate(clinic.id, code, now);
    if (!found?.patient) return { valid: false };
    const author = demoMembers(clinic.id).find((member) => member.user_id === found.record.uploaded_by);
    return {
      valid: true,
      clinicName: clinic.name,
      doctorName: author?.display_name ?? found.appointment?.requested_doctor ?? null,
      prcNumber: author?.prc_number ?? null,
      specialty: author?.specialty ?? null,
      patientInitials: maskInitials(found.patient.full_name),
      issuedOn: new Date(new Date(found.record.created_at).getTime() + 8 * 3600000).toISOString().slice(0, 10),
      restDays: found.record.cert_rest_days ?? null,
    };
  }

  const { data, error } = await supabase.rpc("verify_medical_cert", { p_slug: slug, p_code: code });
  const row = (data ?? {}) as Record<string, unknown>;
  if (error || row.valid !== true) return { valid: false };
  return {
    valid: true,
    clinicName: String(row.clinic_name ?? ""),
    doctorName: typeof row.doctor_name === "string" ? row.doctor_name : null,
    prcNumber: typeof row.prc_number === "string" ? row.prc_number : null,
    specialty: typeof row.specialty === "string" ? row.specialty : null,
    patientInitials: String(row.patient_initials ?? ""),
    issuedOn: String(row.issued_on ?? ""),
    restDays: typeof row.rest_days === "number" ? row.rest_days : null,
  };
}
