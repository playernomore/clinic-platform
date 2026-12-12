import assert from "node:assert/strict";
import { test } from "node:test";

import { bookingAckLines, folioSlipLines, pair, SLIP_COLUMNS, wrap } from "../src/print/folioText.ts";

const summary = {
  property: { name: "Casa Alon Beach Resort", address: "Sitio Demo, San Juan, La Union", tin: "123-456-789-000", is_vat_registered: true },
  booking: {
    code: "VH-ABC234", guest_name: "Juan Dela Cruz", check_in_date: "2026-12-20", check_out_date: "2026-12-22",
    adults: 2, children: 1, status: "checked_out", room_number: "101", room_type: "Deluxe Sea View", nights: 2,
  },
  totals: {
    gross_room_total: 10000, vat_exempt_deduction: 297.62, sc_pwd_discount: 496.03, net_room_total: 9206.35,
    charges_total: 250, amount_paid: 9456.35, balance: 0,
  },
  charges: [{ description: "Minibar", type: "minibar", amount: 250, at: "2026-12-21T10:00:00Z" }],
  payments: [{ method: "gcash", reference: "GC-778", amount: 4456.35, at: "2026-12-22T03:00:00Z" }],
  sc_pwd: [{ full_name: "Lola Basyang", id_type: "OSCA", id_number: "OSCA-12345" }],
  folio: { status: "settled", bir_invoice_ref: "0001234", settled_at: "2026-12-22T03:01:00Z" },
};

for (const width of ["58", "80", "a4"]) {
  test(`folio slip (${width}): fits the paper and states the BIR boundary`, () => {
    const lines = folioSlipLines(summary, width);
    const cols = SLIP_COLUMNS[width];
    for (const l of lines) assert.ok(l.length <= cols, `"${l}" is ${l.length} > ${cols}`);
    const text = lines.join("\n");
    const flat = lines.join(" ").replace(/\s+/g, " ");
    assert.match(text, /GUEST FOLIO SUMMARY/);
    assert.match(text, /NOT AN OFFICIAL RECEIPT/);
    assert.match(text, /NOT A BIR SALES INVOICE/);
    assert.match(text, /BIR Sales Invoice #\s+0001234/);
    assert.match(flat, /Lola Basyang - OSCA ID OSCA-12345/);
    assert.match(text, /Less 20% SC\/PWD discount\s+-496\.03/);
    assert.match(text, /Paid GCash GC-778\s+-4,456\.35/);
    assert.match(text, /Paid earlier \(deposit\)\s+-5,000\.00/);
    assert.match(text, /BALANCE\s+0\.00/);
    assert.match(flat, /issued separately by Casa Alon Beach Resort/);
  });
}

test("folio slip: open folio says it is not settled; ack slip is not a receipt", () => {
  const open = { ...summary, folio: { status: "open", bir_invoice_ref: null, settled_at: null } };
  assert.match(folioSlipLines(open, "58").join("\n"), /FOLIO OPEN - NOT YET SETTLED/);
  assert.doesNotMatch(folioSlipLines(open, "58").join("\n"), /BIR Sales Invoice #/);
  const ack = bookingAckLines(summary, "58").join("\n");
  assert.match(ack, /BOOKING ACKNOWLEDGEMENT/);
  assert.match(ack, /NOT AN OFFICIAL RECEIPT/);
});

test("slip helpers: wrap breaks long words, pair right-aligns", () => {
  assert.deepEqual(wrap("ABCDEFGHIJ", 4), ["ABCD", "EFGH", "IJ"]);
  assert.deepEqual(pair("Room", "1.00", 10), ["Room  1.00"]);
  const long = pair("A very long description of a charge", "123.00", 20);
  assert.ok(long.every((l) => l.length <= 20));
  assert.ok(long.at(-1).endsWith("123.00"));
});
