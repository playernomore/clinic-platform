import { useState } from "react";

import type { Booking } from "../lib/api";
import { computeScPwdDiscount, formatPeso } from "../lib/pricing";

/**
 * Pro-rated Senior Citizen / PWD room discount:
 * (room total ÷ total guests) × SC/PWD count, remove 12% VAT, then deduct 20%.
 * The preview runs in the browser; apply_sc_pwd_discount() recomputes and saves it.
 */
export function ScPwdCalculator({ booking, vatRegistered, busy, onApply }: {
  booking: Booking;
  vatRegistered: boolean;
  busy: boolean;
  onApply: (count: number, ids: string[]) => Promise<boolean>;
}) {
  const totalGuests = booking.adults + booking.children;
  const [count, setCount] = useState(booking.sc_pwd_count);
  const [ids, setIds] = useState<string[]>(() => {
    const saved = Array.isArray(booking.osca_pwd_ids) ? booking.osca_pwd_ids : [];
    return Array.from({ length: booking.sc_pwd_count }, (_, i) => saved[i] ?? "");
  });

  const gross = Number(booking.gross_room_total);
  const calc = computeScPwdDiscount({ roomTotal: gross, totalGuests, scPwdCount: count, vatRegistered });
  const idsOk = ids.length === count && ids.every((id) => id.trim().length >= 3);

  function changeCount(next: number) {
    setCount(next);
    setIds((prev) => Array.from({ length: next }, (_, i) => prev[i] ?? ""));
  }

  return (
    <div className="space-y-2 rounded-lg ring-1 ring-stone-200 p-3">
      <p className="text-sm font-semibold">Senior Citizen / PWD discount</p>
      <div className="flex items-center gap-2">
        <label className="text-sm text-stone-600" htmlFor="sc-count">SC/PWD guests</label>
        <select id="sc-count" className="input w-20" value={count} onChange={(e) => changeCount(Number(e.target.value))}>
          {Array.from({ length: totalGuests + 1 }, (_, i) => <option key={i} value={i}>{i}</option>)}
        </select>
        <span className="text-xs text-stone-500">of {totalGuests}</span>
      </div>
      {ids.map((id, i) => (
        <input key={i} className="input" placeholder={`OSCA / PWD ID #${i + 1}`} maxLength={40} value={id}
          onChange={(e) => setIds((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))} aria-label={`OSCA or PWD ID ${i + 1}`} />
      ))}
      <dl className="space-y-0.5 rounded bg-stone-50 p-2 text-xs tabular-nums">
        <Line label={`Share: ${formatPeso(gross)} ÷ ${totalGuests} × ${count}`} value={calc.share} />
        <Line label={vatRegistered ? "VAT removed (÷ 1.12)" : "VAT removed (not VAT-registered)"} value={-calc.vatExemptDeduction} />
        <Line label="20% discount" value={-calc.scPwdDiscount} />
        <Line label="Room total after discount" value={calc.netTotal} bold />
      </dl>
      <button className="btn-secondary w-full" disabled={busy || (count > 0 && !idsOk) || count === booking.sc_pwd_count && count === 0}
        onClick={() => onApply(count, ids.map((s) => s.trim()))}>
        Apply discount
      </button>
    </div>
  );
}

function Line({ label, value, bold }: { label: string; value: number; bold?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${bold ? "font-bold" : ""}`}>
      <dt className="text-stone-600">{label}</dt>
      <dd>{formatPeso(value)}</dd>
    </div>
  );
}
