import "server-only";

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

import { BILLING_TYPE_LABEL } from "@/lib/admin/quote-rules";
import { BRAND } from "@/lib/brand";
import type { SalesInvoiceItemRow, SalesInvoiceRow } from "@/types/database";

/** A4 quote or invoice from VELTY Solutions (020). */

const INK = rgb(0.07, 0.09, 0.13);
const MUTED = rgb(0.38, 0.42, 0.48);
const LINE = rgb(0.85, 0.87, 0.9);

function safe(text: string): string {
  return text.replace(/[^\x20-\x7e -ÿ–—‘’“”•]/g, "");
}

/** "PHP 1,234.50": the standard fonts have no peso sign. */
function php(amount: number): string {
  return `PHP ${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export async function renderQuote(input: {
  invoice: SalesInvoiceRow;
  items: SalesInvoiceItemRow[];
  dateLabel: string;
}): Promise<Uint8Array> {
  const { invoice, items } = input;
  const word = invoice.kind === "quote" ? "QUOTATION" : "INVOICE";
  const doc = await PDFDocument.create();
  doc.setTitle(`${word} ${invoice.invoice_no}`);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595.28, 841.89]);
  const left = 56;
  const right = 539.28;
  let y = 785;

  const text = (value: string, x: number, at: number, size = 10, font = regular, color = INK) =>
    page.drawText(safe(value), { x, y: at, size, font, color });
  const rightText = (value: string, x: number, at: number, size = 10, font = regular, color = INK) =>
    page.drawText(safe(value), { x: x - font.widthOfTextAtSize(safe(value), size), y: at, size, font, color });

  text(BRAND.company, left, y, 18, bold);
  rightText(word, right, y, 18, bold);
  y -= 16;
  text(`${BRAND.product} clinic software and services`, left, y, 9, regular, MUTED);
  rightText(`No. ${invoice.invoice_no}`, right, y, 10);
  y -= 14;
  rightText(`Date: ${input.dateLabel}`, right, y, 10);
  if (invoice.status === "paid") {
    y -= 14;
    rightText(`PAID${invoice.payment_reference ? ` · Ref ${invoice.payment_reference}` : ""}`, right, y, 10, bold, rgb(0.02, 0.5, 0.3));
  } else if (invoice.status === "void") {
    y -= 14;
    rightText("VOID", right, y, 10, bold, rgb(0.7, 0.1, 0.1));
  }

  y -= 34;
  text("Bill to", left, y, 9, regular, MUTED);
  y -= 15;
  text(invoice.bill_to_name, left, y, 12, bold);

  // Table
  y -= 34;
  const cols = { item: left, billing: 262, qty: 360, unit: 450, amount: right };
  text("Item", cols.item, y, 9, bold, MUTED);
  text("Billing", cols.billing, y, 9, bold, MUTED);
  rightText("Qty", cols.qty, y, 9, bold, MUTED);
  rightText("Unit price", cols.unit, y, 9, bold, MUTED);
  rightText("Amount", cols.amount, y, 9, bold, MUTED);
  y -= 8;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.7, color: LINE });

  let total = 0;
  for (const item of items) {
    y -= 18;
    const amount = Number(item.amount_php);
    total += amount;
    let desc = safe(item.description);
    while (desc.length > 3 && regular.widthOfTextAtSize(desc, 10) > 190) desc = `${desc.slice(0, -4)}...`;
    text(desc, cols.item, y);
    text(BILLING_TYPE_LABEL[item.billing_type] ?? item.billing_type, cols.billing, y, 9, regular, MUTED);
    rightText(String(item.quantity), cols.qty, y);
    rightText(php(Number(item.unit_price_php)), cols.unit, y);
    rightText(php(amount), cols.amount, y);
    y -= 8;
    page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.5, color: LINE });
  }
  y -= 24;
  rightText("Total", cols.unit, y, 12, bold);
  rightText(php(total), cols.amount, y, 12, bold);

  const recurring = items.some((item) => item.billing_type === "recurring" || item.billing_type === "subscription");
  if (recurring) {
    y -= 18;
    rightText("Monthly items repeat every month until stopped.", right, y, 8, regular, MUTED);
  }

  if (invoice.notes) {
    y -= 40;
    text("Notes", left, y, 9, bold, MUTED);
    for (const para of invoice.notes.split("\n").map(safe)) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (regular.widthOfTextAtSize(next, 10) > right - left) {
          y -= 14;
          text(line, left, y);
          line = word;
        } else line = next;
      }
      y -= 14;
      text(line, left, y);
    }
  }

  text(`${BRAND.company} · Thank you for choosing ${BRAND.product}.`, left, 40, 8, regular, MUTED);
  return doc.save();
}
