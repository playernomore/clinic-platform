import "server-only";

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

import type { DispensarySaleRow, PatientRow } from "@/types/database";
import { DISCOUNT_LABEL } from "@/lib/dispensary/rules";
import { formatManilaDate, formatManilaTime } from "@/lib/format";

/**
 * Dispensary charge slip (018), A5. Privacy-safe: medicines and amounts only,
 * no diagnosis or notes. The patient appears as initials, except on a Senior /
 * PWD sale, where the name and ID number are required for the discount record.
 * Not an official receipt.
 */

const INK = rgb(0.07, 0.09, 0.13);
const MUTED = rgb(0.4, 0.44, 0.5);
const W = 419.53;
const H = 595.28;
const M = 32;

const safe = (text: string) => text.replace(/[^\x20-\x7e -ÿ–—‘’“”]/g, "");
const money = (n: number) => `PHP ${Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join(" ");
}

type Line = { medicine_name?: unknown; quantity?: unknown; amount?: unknown };

export async function renderChargeSlip(input: {
  clinic: { name: string; address: string | null; phone: string | null };
  sale: DispensarySaleRow;
  patient: Pick<PatientRow, "full_name"> | null;
  now: Date;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Charge slip #${input.sale.sale_number ?? ""}`);
  const page = doc.addPage([W, H]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let y = H - M;

  const text = (p: PDFPage, value: string, x: number, size: number, f: PDFFont = font, color = INK) =>
    p.drawText(safe(value), { x, y, size, font: f, color });
  const right = (value: string, size: number, f: PDFFont = font) =>
    page.drawText(safe(value), { x: W - M - f.widthOfTextAtSize(safe(value), size), y, size, font: f, color: INK });

  text(page, input.clinic.name, M, 14, bold);
  y -= 14;
  for (const line of [input.clinic.address, input.clinic.phone].filter((v): v is string => !!v)) {
    text(page, line, M, 9, font, MUTED);
    y -= 12;
  }
  y -= 8;
  text(page, "CHARGE SLIP", M, 12, bold);
  right(`No. ${input.sale.sale_number ?? "—"}`, 10, bold);
  y -= 14;
  text(page, `${formatManilaDate(input.sale.created_at)} ${formatManilaTime(input.sale.created_at)}`, M, 9, font, MUTED);
  y -= 14;

  const discounted = input.sale.discount_type !== "none";
  if (input.patient) {
    text(page, `Patient: ${discounted ? input.patient.full_name : initials(input.patient.full_name)}`, M, 10);
    y -= 13;
  }
  if (discounted) {
    text(page, `${DISCOUNT_LABEL[input.sale.discount_type]} ID: ${input.sale.discount_id ?? ""}`, M, 10);
    y -= 13;
  }
  y -= 6;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.7, color: MUTED });
  y -= 16;

  text(page, "Medicine", M, 9, bold, MUTED);
  page.drawText("Qty", { x: W - M - 150, y, size: 9, font: bold, color: MUTED });
  right("Amount", 9, bold);
  y -= 14;
  const lines = (Array.isArray(input.sale.items) ? input.sale.items : []) as Line[];
  for (const line of lines) {
    let name = safe(String(line.medicine_name ?? ""));
    if (font.widthOfTextAtSize(name, 10) > W - 2 * M - 170) {
      while (font.widthOfTextAtSize(`${name}...`, 10) > W - 2 * M - 170 && name.length > 4) name = name.slice(0, -1);
      name = `${name}...`;
    }
    text(page, name, M, 10);
    page.drawText(String(line.quantity ?? ""), { x: W - M - 150, y, size: 10, font, color: INK });
    right(money(Number(line.amount ?? 0)), 10);
    y -= 14;
    if (y < 140) break;
  }
  y -= 4;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.7, color: MUTED });
  y -= 16;

  const totals: [string, number, boolean][] = [["Subtotal", Number(input.sale.subtotal), false]];
  if (discounted) {
    if (Number(input.sale.vat_exempt_amount) > 0) totals.push(["Less: VAT exempt", -Number(input.sale.vat_exempt_amount), false]);
    totals.push(["Less: 20% discount", -Number(input.sale.discount_amount), false]);
  }
  totals.push(["TOTAL", Number(input.sale.total_payable), true]);
  for (const [label, amount, strong] of totals) {
    page.drawText(label, { x: W - M - 200, y, size: strong ? 12 : 10, font: strong ? bold : font, color: INK });
    right(amount < 0 ? `(${money(-amount)})` : money(amount), strong ? 12 : 10, strong ? bold : font);
    y -= strong ? 18 : 14;
  }

  y = M + 24;
  text(page, "This is not an official receipt.", M, 8, font, MUTED);
  y -= 11;
  text(page, "Contains no diagnosis or clinical notes. Data Privacy Act of 2012 (RA 10173).", M, 8, font, MUTED);
  return doc.save();
}
