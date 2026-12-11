/**
 * Plain-text slips for 58mm (32 columns) and 80mm (48 columns) thermal
 * printers, and A4 (80 columns). Pure functions, no DOM: tests/folio-slip.test.mjs.
 *
 * BIR boundary: VELTY prints a GUEST FOLIO SUMMARY (a statement of charges)
 * and a booking acknowledgement. Neither is an official receipt or a BIR Sales
 * Invoice; every slip says so at the top. The hotel issues its own manual BIR
 * Sales Invoice, and its number (entered at check-out) is printed here only as
 * a cross-reference.
 */

export type SlipWidth = "58" | "80" | "a4";
export const SLIP_COLUMNS: Record<SlipWidth, number> = { "58": 32, "80": 48, a4: 80 };

export type FolioSummary = {
  property: { name: string; address: string | null; tin: string | null; is_vat_registered: boolean };
  booking: {
    code: string | null; guest_name: string | null; check_in_date: string; check_out_date: string;
    adults: number; children: number; status: string; room_number: string | null; room_type: string | null; nights: number;
  };
  totals: {
    gross_room_total: number | null; vat_exempt_deduction: number | null; sc_pwd_discount: number | null;
    net_room_total: number | null; charges_total: number; amount_paid: number; balance: number;
  };
  charges: Array<{ description: string; type: string; amount: number; at: string }>;
  payments: Array<{ method: string; reference: string | null; amount: number; at: string }>;
  sc_pwd: Array<{ full_name: string; id_type: "OSCA" | "PWD"; id_number: string }>;
  folio: { status: "open" | "settled" | "void"; bir_invoice_ref: string | null; settled_at: string | null } | null;
};

const METHOD_LABEL: Record<string, string> = {
  cash: "Cash", gcash: "GCash", qr_ph: "QR Ph", maya: "Maya", card: "Card", bank: "Bank transfer",
};

export function money(value: number | string | null | undefined): string {
  const n = Math.round(Number(value ?? 0) * 100) / 100;
  const text = Math.abs(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 ? `-${text}` : text;
}

function manilaDate(iso: string): string {
  return new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium" }).format(new Date(iso));
}
function day(ymd: string): string {
  return manilaDate(`${ymd}T12:00:00+08:00`);
}

/** Wraps text to the slip width, breaking long words. */
export function wrap(text: string, cols: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const raw of text.split(/\s+/).filter(Boolean)) {
    let word = raw;
    while (word.length > cols) {
      if (line) { out.push(line); line = ""; }
      out.push(word.slice(0, cols));
      word = word.slice(cols);
    }
    if (!line) line = word;
    else if (line.length + 1 + word.length <= cols) line += ` ${word}`;
    else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}

export function center(text: string, cols: number): string[] {
  return wrap(text, cols).map((l) => " ".repeat(Math.floor((cols - l.length) / 2)) + l);
}

/** Label on the left, amount on the right; the label wraps if it must. */
export function pair(label: string, value: string, cols: number): string[] {
  const room = cols - value.length - 1;
  const lines = wrap(label, Math.max(room, 8));
  const last = lines.pop() ?? "";
  if (last.length <= room) return [...lines, last + " ".repeat(cols - last.length - value.length) + value];
  return [...lines, last, " ".repeat(cols - value.length) + value];
}

function rule(cols: number, ch = "-"): string {
  return ch.repeat(cols);
}

function header(s: FolioSummary, cols: number, title: string): string[] {
  const p = s.property;
  return [
    ...center(p.name, cols),
    ...(p.address ? center(p.address, cols) : []),
    ...(p.tin ? center(`${p.is_vat_registered ? "VAT Reg" : "Non-VAT Reg"} TIN ${p.tin}`, cols) : []),
    rule(cols, "="),
    ...center(title, cols),
    ...center("NOT AN OFFICIAL RECEIPT", cols),
    ...center("NOT A BIR SALES INVOICE", cols),
    rule(cols, "="),
  ];
}

function stay(s: FolioSummary, cols: number): string[] {
  const b = s.booking;
  const guests = `${b.adults} adult${b.adults === 1 ? "" : "s"}${b.children ? `, ${b.children} child${b.children === 1 ? "" : "ren"}` : ""}`;
  return [
    ...pair("Booking", b.code ?? "-", cols),
    ...pair("Guest", b.guest_name ?? "-", cols),
    ...pair("Room", [b.room_number, b.room_type].filter(Boolean).join(" ") || "-", cols),
    ...pair("Check-in", day(b.check_in_date), cols),
    ...pair("Check-out", day(b.check_out_date), cols),
    ...pair("Nights", String(b.nights), cols),
    ...pair("Guests", guests, cols),
  ];
}

/** The Guest Folio Summary: charges, SC/PWD breakdown, payments, balance, BIR invoice cross-reference. */
export function folioSlipLines(s: FolioSummary, width: SlipWidth): string[] {
  const cols = SLIP_COLUMNS[width];
  const t = s.totals;
  const lines = [...header(s, cols, "GUEST FOLIO SUMMARY"), ...stay(s, cols), rule(cols)];
  lines.push(...pair("Room charges", money(t.gross_room_total), cols));
  if (Number(t.vat_exempt_deduction) > 0) lines.push(...pair("Less VAT exempt (SC/PWD)", money(-Number(t.vat_exempt_deduction)), cols));
  if (Number(t.sc_pwd_discount) > 0) lines.push(...pair("Less 20% SC/PWD discount", money(-Number(t.sc_pwd_discount)), cols));
  lines.push(...pair("Room total", money(t.net_room_total), cols));
  for (const c of s.charges) lines.push(...pair(c.description, money(c.amount), cols));
  lines.push(rule(cols));
  lines.push(...pair("TOTAL CHARGES", money(Number(t.net_room_total ?? 0) + Number(t.charges_total)), cols));
  for (const p of s.payments) {
    lines.push(...pair(`Paid ${METHOD_LABEL[p.method] ?? p.method}${p.reference ? ` ${p.reference}` : ""}`, money(-p.amount), cols));
  }
  const ledger = s.payments.reduce((sum, p) => sum + Number(p.amount), 0);
  const earlier = Math.round((Number(t.amount_paid) - ledger) * 100) / 100;
  if (earlier > 0) lines.push(...pair("Paid earlier (deposit)", money(-earlier), cols));
  lines.push(...pair("BALANCE", money(t.balance), cols));
  if (s.sc_pwd.length) {
    lines.push(rule(cols), "Senior Citizen / PWD guests:");
    for (const g of s.sc_pwd) lines.push(...wrap(`${g.full_name} - ${g.id_type} ID ${g.id_number}`, cols));
  }
  lines.push(rule(cols));
  if (s.folio?.status === "settled" && s.folio.bir_invoice_ref) {
    lines.push(...pair("BIR Sales Invoice #", s.folio.bir_invoice_ref, cols));
    if (s.folio.settled_at) lines.push(...pair("Settled", manilaDate(s.folio.settled_at), cols));
  } else if (s.folio?.status === "void") {
    lines.push(...center("FOLIO VOID (booking cancelled)", cols));
  } else {
    lines.push(...center("FOLIO OPEN - NOT YET SETTLED", cols));
  }
  lines.push(
    "",
    ...wrap(`The official BIR Sales Invoice is issued separately by ${s.property.name}.`, cols),
    "",
    ...center("Powered by VELTY Solutions", cols),
  );
  return lines;
}

/** Booking / deposit acknowledgement for the guest (also not a receipt). */
export function bookingAckLines(s: FolioSummary, width: SlipWidth): string[] {
  const cols = SLIP_COLUMNS[width];
  return [
    ...header(s, cols, "BOOKING ACKNOWLEDGEMENT"),
    ...stay(s, cols),
    rule(cols),
    ...pair("Room total", money(s.totals.net_room_total), cols),
    ...pair("Deposit / paid", money(s.totals.amount_paid), cols),
    ...pair("Balance at check-in", money(Number(s.totals.net_room_total ?? 0) - Number(s.totals.amount_paid)), cols),
    "",
    ...wrap(`The official BIR Sales Invoice is issued by ${s.property.name} when you settle your stay.`, cols),
    "",
    ...center("Powered by VELTY Solutions", cols),
  ];
}
