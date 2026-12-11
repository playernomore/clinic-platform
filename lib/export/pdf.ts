import "server-only";

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";

import type { AppointmentRow, MedicalRecordRow, PatientRow } from "@/types/database";
import { ageOn, formatManilaDate, formatManilaTime, formatMobile } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/queue/rules";
import { RECORD_TYPE_LABEL, formatBytes } from "@/lib/records/rules";

/**
 * PDFs built with pdf-lib: the patient summary inside the export ZIP and a
 * printable copy of one written note (prescription, certificate, SOAP).
 * Standard fonts only (WinAnsi), so characters they cannot draw are replaced.
 */

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 50;
const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.42, 0.42, 0.46);
const RULE = rgb(0.85, 0.85, 0.88);

export type ClinicHeader = { name: string; address?: string | null; phone?: string | null; email?: string | null };

class Writer {
  doc: PDFDocument;
  font!: PDFFont;
  bold!: PDFFont;
  page!: PDFPage;
  y = 0;
  private safe = new Map<string, string>();
  private footer: string;

  private constructor(doc: PDFDocument, footer: string) {
    this.doc = doc;
    this.footer = footer;
  }

  static async create(title: string, footer: string) {
    const doc = await PDFDocument.create();
    doc.setTitle(title);
    doc.setProducer("VELTY Care");
    doc.setCreator("VELTY Care");
    const writer = new Writer(doc, footer);
    writer.font = await doc.embedFont(StandardFonts.Helvetica);
    writer.bold = await doc.embedFont(StandardFonts.HelveticaBold);
    writer.newPage();
    return writer;
  }

  newPage() {
    this.page = this.doc.addPage(A4);
    this.y = A4[1] - MARGIN;
  }

  /** Replace characters the standard font cannot encode. */
  clean(text: string): string {
    let out = "";
    for (const ch of text.normalize("NFC").replace(/\t/g, "    ")) {
      let mapped = this.safe.get(ch);
      if (mapped === undefined) {
        try {
          this.font.encodeText(ch);
          mapped = ch;
        } catch {
          const plain = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
          mapped = ch === "₱" ? "PHP " : plain && plain !== ch ? this.clean(plain) : "?";
        }
        this.safe.set(ch, mapped);
      }
      out += mapped;
    }
    return out;
  }

  wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const lines: string[] = [];
    for (const paragraph of text.replace(/\r\n?/g, "\n").split("\n").map((part) => this.clean(part))) {
      if (!paragraph.trim()) {
        lines.push("");
        continue;
      }
      let line = "";
      for (const word of paragraph.split(/ +/)) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= width) {
          line = candidate;
          continue;
        }
        if (line) lines.push(line);
        // A single word wider than the line: hard-break it.
        let rest = word;
        while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
          let cut = rest.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut -= 1;
          lines.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        line = rest;
      }
      lines.push(line);
    }
    return lines;
  }

  ensure(height: number) {
    if (this.y - height < MARGIN + 20) this.newPage();
  }

  text(text: string, opts: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; indent?: number; gap?: number } = {}) {
    const size = opts.size ?? 10;
    const font = opts.bold ? this.bold : this.font;
    const indent = opts.indent ?? 0;
    const lineHeight = size * 1.35;
    for (const line of this.wrap(text, font, size, A4[0] - MARGIN * 2 - indent)) {
      this.ensure(lineHeight);
      this.y -= lineHeight;
      if (line) this.page.drawText(line, { x: MARGIN + indent, y: this.y, size, font, color: opts.color ?? INK });
    }
    this.y -= opts.gap ?? 0;
  }

  rule(gap = 8) {
    this.ensure(gap * 2);
    this.y -= gap;
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: A4[0] - MARGIN, y: this.y },
      thickness: 0.7,
      color: RULE,
    });
    this.y -= gap;
  }

  /** Label/value rows in two columns. */
  pairs(rows: [string, string | null | undefined][]) {
    for (const [label, value] of rows) {
      const lines = this.wrap(value || "-", this.font, 10, A4[0] - MARGIN * 2 - 130);
      this.ensure(lines.length * 13.5);
      this.y -= 13.5;
      this.page.drawText(this.clean(label), { x: MARGIN, y: this.y, size: 10, font: this.font, color: MUTED });
      lines.forEach((line, i) => {
        if (i > 0) this.y -= 13.5;
        this.page.drawText(line, { x: MARGIN + 130, y: this.y, size: 10, font: this.font, color: INK });
      });
    }
  }

  async finish(): Promise<Uint8Array> {
    const pages = this.doc.getPages();
    pages.forEach((page, i) => {
      const label = this.clean(`${this.footer}  ·  Page ${i + 1} of ${pages.length}`);
      page.drawText(label, { x: MARGIN, y: MARGIN - 20, size: 8, font: this.font, color: MUTED });
    });
    return this.doc.save();
  }
}

function header(w: Writer, clinic: ClinicHeader, title: string) {
  w.text(clinic.name, { size: 16, bold: true });
  const contact = [clinic.address, clinic.phone, clinic.email].filter(Boolean).join("  ·  ");
  if (contact) w.text(contact, { size: 9, color: MUTED });
  w.rule(10);
  w.text(title, { size: 13, bold: true, gap: 4 });
}

function patientRows(patient: PatientRow, now: Date): [string, string | null][] {
  const age = ageOn(patient.birth_date, now);
  return [
    ["Patient", patient.full_name],
    ["Patient ID", patient.id],
    ["Birth date", patient.birth_date ? `${formatManilaDate(`${patient.birth_date}T00:00:00+08:00`)}${age != null ? ` (${age} years)` : ""}` : null],
    ["Sex", patient.sex],
    ["Mobile", formatMobile(patient.mobile_number)],
    ["Senior / PWD ID", patient.senior_pwd_id],
  ];
}

function stamp(iso: string): string {
  return `${formatManilaDate(iso)} ${formatManilaTime(iso)}`;
}

export async function renderChartSummary(input: {
  clinic: ClinicHeader;
  patient: PatientRow;
  appointments: AppointmentRow[];
  records: MedicalRecordRow[];
  filesInZip: Map<string, string>;
  generatedAt: Date;
  generatedBy: string;
}): Promise<Uint8Array> {
  const { patient, generatedAt } = input;
  const w = await Writer.create(
    "Patient record summary",
    `${input.clinic.name} · Patient record summary · Generated ${stamp(generatedAt.toISOString())} · Confidential (RA 10173)`,
  );
  header(w, input.clinic, "Patient record summary");
  w.text(`Generated ${stamp(generatedAt.toISOString())} by ${input.generatedBy}. Confidential medical information.`, {
    size: 9,
    color: MUTED,
    gap: 6,
  });
  w.pairs(patientRows(patient, generatedAt));
  if (patient.notes) w.pairs([["Notes", patient.notes]]);

  w.rule(12);
  w.text(`Visits (${input.appointments.length})`, { size: 12, bold: true, gap: 2 });
  if (!input.appointments.length) w.text("No visits recorded.", { color: MUTED });
  for (const appt of input.appointments) {
    const bits = [
      STATUS_LABEL[appt.status],
      appt.visit_type === "walk_in" ? "Walk-in" : "Online booking",
      appt.requested_doctor,
      appt.branch_name,
      appt.hmo_provider ? `HMO: ${appt.hmo_provider}` : null,
    ].filter(Boolean);
    w.text(`${stamp(appt.scheduled_at)}  -  ${bits.join(" · ")}`, { size: 10 });
  }

  const notes = input.records.filter((record) => record.clinical_notes);
  w.rule(12);
  w.text(`Clinical notes (${notes.length})`, { size: 12, bold: true, gap: 2 });
  if (!notes.length) w.text("No written notes.", { color: MUTED });
  for (const record of notes) {
    w.ensure(60);
    w.text(`${RECORD_TYPE_LABEL[record.record_type]}: ${record.title}`, { bold: true, gap: 0 });
    w.text(stamp(record.created_at), { size: 9, color: MUTED, gap: 2 });
    w.text(record.clinical_notes ?? "", { indent: 10, gap: 8 });
  }

  const files = input.records.filter((record) => record.storage_path);
  w.rule(12);
  w.text(`Attached files (${files.length})`, { size: 12, bold: true, gap: 2 });
  if (!files.length) w.text("No files.", { color: MUTED });
  for (const record of files) {
    const inZip = input.filesInZip.get(record.id);
    w.text(
      `${formatManilaDate(record.created_at)}  -  ${RECORD_TYPE_LABEL[record.record_type]}: ${record.title}` +
        (record.file_size_bytes ? ` (${formatBytes(record.file_size_bytes)})` : ""),
    );
    w.text(inZip ? `In this ZIP: ${inZip}` : "File could not be included; ask the clinic.", {
      size: 9,
      color: MUTED,
      indent: 10,
    });
  }
  return w.finish();
}

export type DocumentDoctor = {
  name: string | null;
  specialty?: string | null;
  prcNumber?: string | null;
  ptrNumber?: string | null;
  s2Number?: string | null;
  signature?: { bytes: Uint8Array; mime: string } | null;
};

const DOCUMENT_TITLE: Partial<Record<MedicalRecordRow["record_type"], string>> = {
  prescription: "Prescription",
  lab_request: "Laboratory / Diagnostic Request",
  medical_cert: "Medical Certificate",
  soap_note: "Consult note",
};

async function embedImage(w: Writer, image: { bytes: Uint8Array; mime: string } | null | undefined) {
  if (!image) return null;
  try {
    return image.mime === "image/png" ? await w.doc.embedPng(image.bytes) : await w.doc.embedJpg(image.bytes);
  } catch {
    return null; // A broken image must never stop the document from printing.
  }
}

/** Letterhead: logo on the left, clinic name and contact beside it. */
async function letterhead(w: Writer, clinic: ClinicHeader & { logo?: { bytes: Uint8Array; mime: string } | null }, title: string) {
  const logo = await embedImage(w, clinic.logo);
  const top = w.y;
  let indent = 0;
  if (logo) {
    const scale = Math.min(56 / logo.height, 120 / logo.width);
    const width = logo.width * scale;
    const height = logo.height * scale;
    w.page.drawImage(logo, { x: MARGIN, y: top - height, width, height });
    indent = width + 12;
  }
  w.text(clinic.name, { size: 16, bold: true, indent });
  const contact = [clinic.address, clinic.phone, clinic.email].filter(Boolean).join("  ·  ");
  if (contact) w.text(contact, { size: 9, color: MUTED, indent });
  if (logo) w.y = Math.min(w.y, top - 58);
  w.rule(10);
  w.text(title, { size: 13, bold: true, gap: 4 });
}

/** Draws a QR code from its module matrix (vector, no image library needed). */
function drawQr(w: Writer, text: string, x: number, y: number, size: number) {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const count = qr.modules.size;
  const cell = size / (count + 2);
  w.page.drawRectangle({ x, y, width: size, height: size, color: rgb(1, 1, 1) });
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (!qr.modules.get(row, col)) continue;
      w.page.drawRectangle({
        x: x + cell * (col + 1),
        y: y + size - cell * (row + 2),
        width: cell + 0.05,
        height: cell + 0.05,
        color: INK,
      });
    }
  }
}

/**
 * A printable e-Rx, lab request, medical certificate or consult note on the
 * clinic letterhead, signed with the doctor's credentials. Certificates carry
 * a QR code to the public verification page.
 */
export async function renderNotePdf(input: {
  clinic: ClinicHeader & { logo?: { bytes: Uint8Array; mime: string } | null };
  patient: PatientRow;
  record: MedicalRecordRow;
  doctor: DocumentDoctor;
  /** Medical certificates: the public /verify URL for the QR code. */
  verifyUrl?: string | null;
  now: Date;
}): Promise<Uint8Array> {
  const { record, patient, doctor } = input;
  const label = DOCUMENT_TITLE[record.record_type] ?? RECORD_TYPE_LABEL[record.record_type];
  const w = await Writer.create(label, `${input.clinic.name} · ${label} · ${stamp(record.created_at)}`);
  await letterhead(w, input.clinic, label);
  w.text(`Date: ${formatManilaDate(record.created_at)}`, { size: 9, color: MUTED, gap: 4 });
  const age = ageOn(patient.birth_date, input.now);
  w.pairs([
    ["Patient", patient.full_name],
    ["Age / Sex", [age != null ? `${age} years` : null, patient.sex].filter(Boolean).join(" / ") || null],
  ]);
  w.rule(10);
  if (record.record_type === "prescription") w.text("Rx", { size: 22, bold: true, gap: 4 });
  w.text(record.clinical_notes ?? "", { size: 11, gap: 10 });
  if (record.record_type === "medical_cert" && record.cert_rest_days != null) {
    w.text(`Recommended rest: ${record.cert_rest_days} day${record.cert_rest_days === 1 ? "" : "s"}`, { size: 11, bold: true, gap: 10 });
  }

  // Signature block, bottom right. The QR code (certificates) sits bottom left.
  const blockHeight = 120;
  w.ensure(blockHeight);
  w.y -= 20;
  const blockX = A4[0] - MARGIN - 210;
  const signature = await embedImage(w, doctor.signature);
  const lineY = w.y - 50;
  if (signature) {
    const scale = Math.min(44 / signature.height, 180 / signature.width);
    w.page.drawImage(signature, {
      x: blockX + 5,
      y: lineY + 2,
      width: signature.width * scale,
      height: signature.height * scale,
    });
  }
  w.page.drawLine({ start: { x: blockX, y: lineY }, end: { x: A4[0] - MARGIN, y: lineY }, thickness: 0.7, color: INK });
  const lines: [string, number, PDFFont, ReturnType<typeof rgb>][] = [
    [doctor.name ?? "Attending physician", 10, w.bold, INK],
    ...(doctor.specialty ? ([[doctor.specialty, 8, w.font, MUTED]] as [string, number, PDFFont, ReturnType<typeof rgb>][]) : []),
    [`PRC Lic. No. ${doctor.prcNumber ?? "________"}`, 8, w.font, INK],
    [`PTR No. ${doctor.ptrNumber ?? "________"}`, 8, w.font, INK],
  ];
  if (record.record_type === "prescription" || doctor.s2Number) lines.push([`S2 No. ${doctor.s2Number ?? "________"}`, 8, w.font, INK]);
  let lineAt = lineY - 12;
  for (const [text, size, font, color] of lines) {
    w.page.drawText(w.clean(text), { x: blockX, y: lineAt, size, font, color });
    lineAt -= size + 4;
  }

  if (record.record_type === "medical_cert" && input.verifyUrl && record.cert_code) {
    const qrSize = 84;
    drawQr(w, input.verifyUrl, MARGIN, lineY - 40, qrSize);
    w.page.drawText("Scan to verify this certificate", { x: MARGIN + qrSize + 8, y: lineY + 24, size: 8, font: w.bold, color: INK });
    w.page.drawText(w.clean(`Code: ${record.cert_code}`), { x: MARGIN + qrSize + 8, y: lineY + 12, size: 8, font: w.font, color: MUTED });
    const short = input.verifyUrl.replace(/^https?:\/\//, "").replace(/\/verify\/.*$/, "/verify");
    w.page.drawText(w.clean(short), { x: MARGIN + qrSize + 8, y: lineY, size: 8, font: w.font, color: MUTED });
  }
  w.y = Math.min(lineAt, lineY - 50) - 10;
  return w.finish();
}
