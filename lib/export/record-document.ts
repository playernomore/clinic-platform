import "server-only";

import type { MedicalRecordRow, PatientRow } from "@/types/database";
import { clinicPublicUrl } from "@/lib/booking/manage-rules";
import { renderNotePdf } from "@/lib/export/pdf";
import { letterheadContact, readBrandingImage, type LetterheadSource } from "@/lib/settings/documents";

/** The author's name and credentials as printed under the signature. */
export type DocumentAuthor = {
  displayName: string | null;
  specialty: string | null;
  prcNumber: string | null;
  ptrNumber: string | null;
  s2Number: string | null;
  signaturePath: string | null;
};

/**
 * e-Rx, lab request, medical certificate or note on the clinic letterhead.
 * Shared by the staff print route and the patient portal download.
 */
export async function renderRecordDocument(
  source: LetterheadSource & { clinic: { slug: string; name: string } },
  input: {
    record: MedicalRecordRow;
    patient: PatientRow;
    author: DocumentAuthor | null;
    requestedDoctor: string | null;
    now: Date;
  },
): Promise<Uint8Array> {
  const contact = letterheadContact(source);
  const [logo, signature] = await Promise.all([
    readBrandingImage(source, contact.logoPath),
    readBrandingImage(source, input.author?.signaturePath),
  ]);
  const { record, author } = input;
  return renderNotePdf({
    clinic: { name: source.clinic.name, address: contact.address, phone: contact.phone, email: contact.email, logo },
    patient: input.patient,
    record,
    doctor: {
      name: author?.displayName ?? input.requestedDoctor,
      specialty: author?.specialty,
      prcNumber: author?.prcNumber,
      ptrNumber: author?.ptrNumber,
      s2Number: author?.s2Number,
      signature,
    },
    verifyUrl: record.cert_code
      ? clinicPublicUrl({ slug: source.clinic.slug, custom_domain: null }, `/verify/${record.cert_code}`)
      : null,
    now: input.now,
  });
}

export function recordFilename(record: Pick<MedicalRecordRow, "record_type" | "created_at">): string {
  return `${record.record_type}-${record.created_at.slice(0, 10)}.pdf`;
}
