// Unit tests for src/lib/pricing.ts. Node >= 22.18 strips the TypeScript types
// on import, so no build step or test framework is needed: `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { computeScPwdDiscount, isWeekendNight, quoteStay, round2 } from "../src/lib/pricing.ts";

test("SC/PWD: P5,000 room, 4 guests, 1 senior, VAT-registered", () => {
  assert.deepEqual(computeScPwdDiscount({ roomTotal: 5000, totalGuests: 4, scPwdCount: 1 }), {
    share: 1250,
    vatExemptDeduction: 133.93,
    scPwdDiscount: 223.21,
    netTotal: 4642.86,
  });
});

test("SC/PWD: matches compute_room_bill() on an 11,000 two-night stay, 2 guests, 1 senior", () => {
  const r = computeScPwdDiscount({ roomTotal: 11000, totalGuests: 2, scPwdCount: 1 });
  assert.equal(r.vatExemptDeduction, 589.29);
  assert.equal(r.scPwdDiscount, 982.14);
  assert.equal(r.netTotal, 9428.57);
});

test("SC/PWD: every guest a senior removes all VAT, then 20%", () => {
  const r = computeScPwdDiscount({ roomTotal: 3360, totalGuests: 2, scPwdCount: 2 });
  assert.equal(r.vatExemptDeduction, 360);
  assert.equal(r.scPwdDiscount, 600);
  assert.equal(r.netTotal, 2400);
});

test("SC/PWD: non-VAT property only takes the 20%", () => {
  const r = computeScPwdDiscount({ roomTotal: 5000, totalGuests: 4, scPwdCount: 1, vatRegistered: false });
  assert.equal(r.vatExemptDeduction, 0);
  assert.equal(r.scPwdDiscount, 250);
  assert.equal(r.netTotal, 4750);
});

test("SC/PWD: no seniors means no discount; bad counts are refused", () => {
  assert.equal(computeScPwdDiscount({ roomTotal: 4500, totalGuests: 3, scPwdCount: 0 }).netTotal, 4500);
  assert.throws(() => computeScPwdDiscount({ roomTotal: 4500, totalGuests: 2, scPwdCount: 3 }));
  assert.throws(() => computeScPwdDiscount({ roomTotal: 4500, totalGuests: 0, scPwdCount: 0 }));
});

test("round2 rounds half away from zero like Postgres", () => {
  assert.equal(round2(1.005), 1.01);
  assert.equal(round2(2.675), 2.68);
  assert.equal(round2(-1.005), -1.01);
});

test("weekend nights are Friday and Saturday; extra pax charged per night", () => {
  assert.equal(isWeekendNight("2026-12-11"), true); // Friday
  assert.equal(isWeekendNight("2026-12-12"), true); // Saturday
  assert.equal(isWeekendNight("2026-12-13"), false); // Sunday
  const rate = { weekday_rate: 4500, weekend_rate: 5500, extra_pax_rate: 800, base_capacity: 2, max_capacity: 4 };
  const q = quoteStay(rate, "2026-12-10", "2026-12-13", 2, 1); // Thu, Fri, Sat
  assert.equal(q.total, 4500 + 5500 + 5500 + 3 * 800);
  assert.equal(q.overCapacity, false);
  assert.equal(quoteStay(rate, "2026-12-10", "2026-12-11", 4, 1).overCapacity, true);
});
