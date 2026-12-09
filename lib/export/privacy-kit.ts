import "server-only";

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/**
 * RA 10173 Clinic Privacy Starter Kit (020): a reception Privacy Notice and a
 * Data Processing Agreement between the clinic (personal information
 * controller) and VELTY Solutions (personal information processor), filled in
 * from the clinic's details. Templates: the clinic's lawyer or DPO should
 * review them before use.
 */

export type PrivacyKitInput = {
  clinicName: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  branches: string[];
  dpoName: string;
  dpoEmail: string | null;
  dpoPhone: string | null;
  /** Long date, e.g. "December 9, 2026". */
  dateLabel: string;
  /** Sub-processors in use, e.g. Google Drive only when backup is on. */
  driveBackup: boolean;
};

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 56;
const WIDTH = A4[0] - MARGIN * 2;
const INK = rgb(0.07, 0.09, 0.13);
const MUTED = rgb(0.38, 0.42, 0.48);

/** pdf-lib's standard fonts are WinAnsi: drop what they cannot draw. */
function safe(text: string): string {
  return text.replace(/[^\x20-\x7e -ÿ–—‘’“”•]/g, "");
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n").map(safe)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) line = next;
      else {
        if (line) lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** A flowing A4 document: headings, paragraphs, bullets, page numbers. */
class Writer {
  private page!: PDFPage;
  private y = 0;
  private pages: PDFPage[] = [];

  constructor(
    private doc: PDFDocument,
    private regular: PDFFont,
    private bold: PDFFont,
    private footer: string,
  ) {
    this.newPage();
  }

  private newPage() {
    this.page = this.doc.addPage(A4);
    this.pages.push(this.page);
    this.y = A4[1] - MARGIN;
  }

  private need(height: number) {
    if (this.y - height < MARGIN + 20) this.newPage();
  }

  title(text: string, sub?: string) {
    this.text(text, { font: this.bold, size: 20, gap: 4 });
    if (sub) this.text(sub, { size: 11, color: MUTED, gap: 14 });
  }

  heading(text: string) {
    this.need(40);
    this.y -= 6;
    this.text(text, { font: this.bold, size: 12, gap: 4 });
  }

  para(text: string, opts: { color?: ReturnType<typeof rgb>; size?: number } = {}) {
    this.text(text, { size: opts.size ?? 10, color: opts.color, gap: 6 });
  }

  bullets(items: string[]) {
    for (const item of items) {
      const lines = wrap(item, this.regular, 10, WIDTH - 14);
      this.need(lines.length * 13.5);
      this.page.drawText("•", { x: MARGIN + 2, y: this.y - 10, size: 10, font: this.regular, color: INK });
      for (const line of lines) {
        this.page.drawText(line, { x: MARGIN + 14, y: this.y - 10, size: 10, font: this.regular, color: INK });
        this.y -= 13.5;
      }
      this.y -= 2;
    }
    this.y -= 4;
  }

  /** Two signature blocks side by side. */
  signatures(left: string[], right: string[]) {
    this.need(110);
    this.y -= 40;
    const col = (WIDTH - 30) / 2;
    [left, right].forEach((lines, i) => {
      const x = MARGIN + i * (col + 30);
      this.page.drawLine({ start: { x, y: this.y }, end: { x: x + col, y: this.y }, thickness: 0.7, color: INK });
      lines.forEach((line, j) => {
        this.page.drawText(safe(line).slice(0, 60), {
          x,
          y: this.y - 13 - j * 13,
          size: j === 0 ? 10 : 9,
          font: j === 0 ? this.bold : this.regular,
          color: j === 0 ? INK : MUTED,
        });
      });
    });
    this.y -= 13 * Math.max(left.length, right.length) + 20;
  }

  private text(text: string, opts: { font?: PDFFont; size: number; color?: ReturnType<typeof rgb>; gap: number }) {
    const font = opts.font ?? this.regular;
    const lead = opts.size * 1.35;
    const lines = wrap(text, font, opts.size, WIDTH);
    for (const line of lines) {
      this.need(lead);
      this.page.drawText(line, { x: MARGIN, y: this.y - opts.size, size: opts.size, font, color: opts.color ?? INK });
      this.y -= lead;
    }
    this.y -= opts.gap;
  }

  finish() {
    this.pages.forEach((page, i) => {
      const label = safe(`${this.footer} · Page ${i + 1} of ${this.pages.length}`);
      page.drawText(label, { x: MARGIN, y: 30, size: 8, font: this.regular, color: MUTED });
    });
  }
}

async function start(title: string, footer: string) {
  const doc = await PDFDocument.create();
  doc.setTitle(safe(title));
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  return { doc, w: new Writer(doc, regular, bold, footer) };
}

function dpoLines(input: PrivacyKitInput): string {
  return [
    `Data Protection Officer: ${input.dpoName}`,
    input.dpoEmail ? `Email: ${input.dpoEmail}` : null,
    input.dpoPhone ? `Phone: ${input.dpoPhone}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

const TEMPLATE_NOTE =
  "Template from the VELTY Solutions RA 10173 Clinic Privacy Starter Kit. Have your lawyer or Data Protection Officer review it before use.";

export async function renderPrivacyNotice(input: PrivacyKitInput): Promise<Uint8Array> {
  const { doc, w } = await start(`Privacy Notice - ${input.clinicName}`, `${input.clinicName} · Privacy Notice`);
  w.title("Privacy Notice", input.clinicName);
  if (input.address || input.phone) w.para([input.address, input.phone].filter(Boolean).join(" · "), { color: MUTED });
  w.para(
    `${input.clinicName} respects your privacy. This notice explains how we collect, use, share and protect your personal and health information under the Data Privacy Act of 2012 (Republic Act No. 10173), its Implementing Rules and Regulations, and the issuances of the National Privacy Commission (NPC).`,
  );

  w.heading("What we collect");
  w.bullets([
    "Your name, birth date, sex, mobile number, email address and address.",
    "Senior Citizen or PWD ID number, HMO and PhilHealth details, when you give them for discounts or claims.",
    "Health information: your history, complaints, findings, diagnoses, consultation notes, prescriptions, laboratory requests and results, medical certificates and images you or your doctor upload.",
    "Visit and payment records: appointments, queue numbers, bills, receipts and proof of payment.",
  ]);

  w.heading("Why we use it");
  w.bullets([
    "To examine, diagnose and treat you, and to keep your medical record.",
    "To book, remind and follow up on your visits by SMS or email.",
    "To issue prescriptions, laboratory requests and medical certificates that can be checked for authenticity.",
    "To bill you, apply Senior Citizen and PWD discounts, and process HMO and PhilHealth claims you ask for.",
    "To meet our duties under the law, including Department of Health, PhilHealth, BIR and public health reporting rules.",
  ]);
  w.para(
    "We process sensitive personal information such as health data only as allowed by Section 13 of RA 10173, mainly for your medical treatment by our doctors and staff, as required by law, or with your consent.",
  );

  w.heading("Who sees it");
  w.bullets([
    "Our doctors and staff, only as their work needs. Every time a record is opened, edited, printed or downloaded, it is logged.",
    "Laboratories, specialists, HMOs and PhilHealth, when needed for your care or a claim you ask for.",
    "Government agencies, when the law requires it.",
    "VELTY Solutions, which runs our clinic system (VELTYCare) for us under a Data Processing Agreement and may not use your data for anything else.",
  ]);
  w.para("We do not sell your personal information.");

  w.heading("How we protect and keep it");
  w.para(
    "Records are kept in an access-controlled cloud system with encrypted connections, role-based access and an audit trail. Paper records are kept in a locked area. We keep your records for as long as needed for your care and for the period required by Department of Health rules and other laws, then dispose of them securely.",
  );

  w.heading("Your rights");
  w.bullets([
    "To be informed of how your data is processed.",
    "To access your records and get a copy, and to have errors corrected.",
    "To object to processing, and to withdraw consent for reminders or other processing based on consent.",
    "To ask for erasure or blocking of data that is no longer needed or was processed unlawfully, subject to legal retention rules.",
    "To data portability, to claim damages, and to file a complaint with the National Privacy Commission (privacy.gov.ph).",
  ]);

  w.heading("Contact us");
  w.para(dpoLines(input));
  if (input.email) w.para(`Clinic email: ${input.email}`);
  w.para(`Effective ${input.dateLabel}.`, { color: MUTED });
  w.para(TEMPLATE_NOTE, { color: MUTED, size: 8 });
  w.finish();
  return doc.save();
}

export async function renderDataProcessingAgreement(input: PrivacyKitInput): Promise<Uint8Array> {
  const { doc, w } = await start(`Data Processing Agreement - ${input.clinicName}`, `${input.clinicName} · Data Processing Agreement`);
  w.title("Data Processing Agreement", `${input.clinicName} and VELTY Solutions`);
  w.para(
    `This Data Processing Agreement ("Agreement") is entered into on ____________________ by ${input.clinicName}${input.address ? `, with address at ${input.address}` : ""} (the "Clinic", the personal information controller), and VELTY Solutions, with address at ______________________________ (the "Processor", the personal information processor), under the Data Privacy Act of 2012 (RA 10173), its Implementing Rules and Regulations, and NPC Circular No. 2016-01 and later issuances.`,
  );

  w.heading("1. Subject matter and duration");
  w.para(
    "The Processor provides the VELTYCare clinic system (website and online booking, queue, patient charts, documents, billing and related add-ons) to the Clinic. This Agreement lasts for as long as the Clinic subscribes, and the confidentiality and return-or-deletion terms survive its end.",
  );

  w.heading("2. Data and data subjects");
  w.bullets([
    "Data subjects: the Clinic's patients and their representatives, and the Clinic's doctors and staff who use the system.",
    "Personal information: names, contact details, birth dates, sex, Senior Citizen or PWD ID numbers, HMO details, appointment and payment records.",
    "Sensitive personal information: health records, consultation notes, prescriptions, laboratory requests and results, medical certificates and uploaded images.",
  ]);

  w.heading("3. The Processor's obligations");
  w.bullets([
    "Process personal data only on the Clinic's documented instructions, including through the Clinic's use of the system, and only to provide the service.",
    "Make sure its personnel with access are bound by confidentiality and access only what their task needs.",
    "Keep organizational, physical and technical security measures, including encryption in transit, role-based access, tenant separation between clinics, backups, and an audit log of access to patient records.",
    "Help the Clinic answer data subject requests (access, correction, portability, erasure or blocking) through the system's export and edit tools.",
    "Notify the Clinic without undue delay, and within 24 hours of knowledge, of a personal data breach affecting the Clinic's data, with the facts the Clinic needs to notify the NPC and data subjects within 72 hours.",
    "Help the Clinic with privacy impact assessments, breach reporting and NPC inquiries, as far as they concern the system.",
    "Make available the information needed to show compliance with this Agreement, and allow reasonable audits on prior notice.",
  ]);

  w.heading("4. Sub-processors");
  w.para("The Clinic authorizes the Processor to use these sub-processors, each bound to equivalent data protection terms:");
  w.bullets([
    "Supabase: database and file storage.",
    "Vercel: application hosting.",
    "Cloudflare: domain name service, website security and bot protection.",
    "Semaphore: SMS booking confirmations and reminders (only when the Clinic uses SMS credits).",
    "Resend: email booking confirmations and reminders.",
    ...(input.driveBackup ? ["Google (Google Drive): the Clinic's own backup copy, in the Clinic's Google account."] : []),
  ]);
  w.para("The Processor will tell the Clinic before adding or replacing a sub-processor, and the Clinic may object on reasonable data protection grounds.");

  w.heading("5. The Clinic's obligations");
  w.bullets([
    "Have a lawful basis for the personal data it puts in the system and give data subjects a privacy notice.",
    "Appoint a Data Protection Officer and keep the Processor informed of the DPO's contact details.",
    "Give system access only to authorized personnel, and deactivate accounts promptly when staff leave.",
  ]);

  w.heading("6. End of the service");
  w.para(
    "When the subscription ends, the Clinic may export its patient records. Unless the law requires the Processor to keep them, the Processor will delete the Clinic's personal data from the live system within 30 days of the Clinic's written request after export, and from backups in their normal cycle, and confirm in writing.",
  );

  w.heading("7. Contacts");
  w.para(`Clinic ${dpoLines(input)}`);
  w.para("Processor Data Protection Officer: ______________________________  Email: ______________________");

  w.signatures(
    [input.clinicName, "Signature over printed name", "Position:", "Date:"],
    ["VELTY Solutions", "Signature over printed name", "Position:", "Date:"],
  );
  w.para(TEMPLATE_NOTE, { color: MUTED, size: 8 });
  w.finish();
  return doc.save();
}
