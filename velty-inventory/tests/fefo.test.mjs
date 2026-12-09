import { test } from "node:test";
import assert from "node:assert/strict";

import { allocateFefo, InsufficientStockError } from "../src/lib/fefo.ts";

const today = "2026-12-09";
const batches = [
  { id: "e", lot_number: "EXPIRED", expiry_date: "2026-12-09", sealed_boxes: 2, loose_pieces: 5, created_at: "2026-01-01" },
  { id: "a", lot_number: "LOT-A", expiry_date: "2027-01-08", sealed_boxes: 1, loose_pieces: 3, created_at: "2026-02-01" },
  { id: "b", lot_number: "LOT-B", expiry_date: "2027-06-27", sealed_boxes: 5, loose_pieces: 0, created_at: "2026-03-01" },
];

test("pieces: skips expired, loose first, opens only what is needed (same as SQL test)", () => {
  const { allocations, updated } = allocateFefo(batches, 10, 15, "piece", today);
  assert.deepEqual(allocations.map((a) => [a.lot_number, a.pieces, a.boxes_opened]), [["LOT-A", 13, 1], ["LOT-B", 2, 1]]);
  assert.deepEqual(updated.get("a"), { sealed_boxes: 0, loose_pieces: 0 });
  assert.deepEqual(updated.get("b"), { sealed_boxes: 4, loose_pieces: 8 });
  assert.equal(updated.has("e"), false);
});

test("boxes: sealed boxes only, earliest expiry first", () => {
  const { allocations } = allocateFefo(batches, 10, 3, "box", today);
  assert.deepEqual(allocations.map((a) => [a.lot_number, a.boxes]), [["LOT-A", 1], ["LOT-B", 2]]);
});

test("insufficient unexpired stock throws", () => {
  assert.throws(() => allocateFefo(batches, 10, 64, "piece", today), InsufficientStockError);
  assert.equal(allocateFefo(batches, 10, 63, "piece", today).allocations.length, 2);
});
