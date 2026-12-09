/**
 * FEFO allocation, mirroring public.complete_pos_sale. Used by the demo store
 * and by the unit tests that pin the behaviour of the SQL function.
 */
export type SaleUnit = "piece" | "box";

export interface FefoBatch {
  id: string;
  lot_number: string;
  expiry_date: string;
  sealed_boxes: number;
  loose_pieces: number;
  created_at: string;
}

export interface Allocation {
  batch_id: string;
  lot_number: string;
  expiry_date: string;
  boxes: number;
  pieces: number;
  boxes_opened: number;
}

export class InsufficientStockError extends Error {
  productName: string;
  shortBy: number;
  constructor(productName: string, shortBy: number) {
    super(`Insufficient unexpired stock for ${productName} (${shortBy} short)`);
    this.name = "InsufficientStockError";
    this.productName = productName;
    this.shortBy = shortBy;
  }
}

export function fefoOrder<T extends FefoBatch>(batches: T[], today: string): T[] {
  return batches
    // Sellable only while expiry_date > today (ISO dates compare as strings).
    .filter((b) => b.expiry_date > today && (b.sealed_boxes > 0 || b.loose_pieces > 0))
    .sort(
      (a, b) =>
        a.expiry_date.localeCompare(b.expiry_date) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
    );
}

/**
 * Returns the allocations and the batches' new counts without mutating input.
 * Throws InsufficientStockError when unexpired stock cannot cover the quantity.
 */
export function allocateFefo<T extends FefoBatch>(
  batches: T[],
  piecesPerBox: number,
  quantity: number,
  unit: SaleUnit,
  today: string,
  productName = "item",
): { allocations: Allocation[]; updated: Map<string, { sealed_boxes: number; loose_pieces: number }> } {
  let remaining = quantity;
  const allocations: Allocation[] = [];
  const updated = new Map<string, { sealed_boxes: number; loose_pieces: number }>();

  for (const b of fefoOrder(batches, today)) {
    if (remaining === 0) break;
    if (unit === "box") {
      const take = Math.min(b.sealed_boxes, remaining);
      if (take === 0) continue;
      remaining -= take;
      updated.set(b.id, { sealed_boxes: b.sealed_boxes - take, loose_pieces: b.loose_pieces });
      allocations.push({ batch_id: b.id, lot_number: b.lot_number, expiry_date: b.expiry_date, boxes: take, pieces: take * piecesPerBox, boxes_opened: 0 });
    } else {
      const takeLoose = Math.min(b.loose_pieces, remaining);
      remaining -= takeLoose;
      const open = Math.min(b.sealed_boxes, Math.ceil(remaining / piecesPerBox));
      const takeOpen = Math.min(open * piecesPerBox, remaining);
      remaining -= takeOpen;
      if (takeLoose + takeOpen === 0) continue;
      updated.set(b.id, {
        sealed_boxes: b.sealed_boxes - open,
        loose_pieces: b.loose_pieces - takeLoose + open * piecesPerBox - takeOpen,
      });
      allocations.push({ batch_id: b.id, lot_number: b.lot_number, expiry_date: b.expiry_date, boxes: 0, pieces: takeLoose + takeOpen, boxes_opened: open });
    }
  }
  if (remaining > 0) throw new InsufficientStockError(productName, remaining);
  return { allocations, updated };
}
