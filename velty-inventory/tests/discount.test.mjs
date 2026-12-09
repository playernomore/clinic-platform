// Run with: npm test   (Node >= 22.18 strips TypeScript types natively)
import { test } from "node:test";
import assert from "node:assert/strict";

import { computeSaleTotals } from "../src/lib/discount.ts";

const line = (quantity, unitPrice, isVatExemptEligible = true) => ({ quantity, unitPrice, isVatExemptEligible });

test("no discount: net equals gross", () => {
  const t = computeSaleTotals([line(15, 5)], "none");
  assert.deepEqual([t.gross, t.vatExemptDeduction, t.scPwdDiscount, t.netPayable], [75, 0, 0, 75]);
});

test("senior citizen: formula on eligible items only (matches SQL test)", () => {
  // 1 box @45 eligible + 1 bottle @120 not eligible
  const t = computeSaleTotals([line(1, 45), line(1, 120, false)], "senior_citizen");
  assert.equal(t.gross, 165);
  assert.equal(t.vatExemptPrice, 40.18); // 45 / 1.12
  assert.equal(t.vatExemptDeduction, 4.82);
  assert.equal(t.scPwdDiscount, 8.04); // 40.18 * 0.20
  assert.equal(t.netPayable, 152.14);
});

test("PWD: ₱112 gross becomes ₱80 net", () => {
  const t = computeSaleTotals([line(1, 112)], "pwd");
  assert.deepEqual([t.vatExemptPrice, t.vatExemptDeduction, t.scPwdDiscount, t.netPayable], [100, 12, 20, 80]);
});

test("rounding matches Postgres round(x, 2) across many amounts", () => {
  for (let cents = 1; cents <= 20000; cents += 7) {
    const t = computeSaleTotals([line(1, cents / 100)], "senior_citizen");
    const vatEx = Math.round((cents / 1.12) * 1e6) / 1e6; // exact-ish reference
    const expectedVatEx = Math.round(vatEx) / 100;
    assert.equal(t.vatExemptPrice, expectedVatEx, `cents=${cents}`);
    assert.equal(Math.round(t.netPayable * 100), cents - Math.round(t.vatExemptDeduction * 100) - Math.round(t.scPwdDiscount * 100));
  }
});
