import assert from "node:assert/strict";
import { test } from "node:test";

import { amountDue, annualMonthlyPrice, PACKAGES, packageFor } from "../server/packages.ts";

test("packages: spec prices, annual = 15% off rounded down to ₱5", () => {
  assert.deepEqual(PACKAGES.map((p) => [p.tier, p.monthly, p.annualMonthly, p.rooms, p.storageGb]), [
    ["A", 1490, 1265, 8, 15],
    ["B", 3490, 2965, 25, 50],
    ["C", 7490, 6365, 75, 150],
  ]);
  for (const p of PACKAGES) assert.equal(annualMonthlyPrice(p.monthly), p.annualMonthly, p.tier);
  assert.equal(packageFor("C").properties, 2);
  assert.equal(amountDue("A", "monthly"), 1490);
  assert.equal(amountDue("B", "annual"), 2965 * 12);
});
