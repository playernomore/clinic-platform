import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Booking } from "../lib/api";
import { computeScPwdDiscount, formatPeso } from "../lib/pricing";

/**
 * Pro-rated Senior Citizen / PWD room discount:
 * (room total ÷ total guests) × SC/PWD count, remove 12% VAT, then deduct 20%.
 * The preview runs in the browser; apply_sc_pwd_discount() recomputes and saves it.
 * Logged per discounted guest: name, ID type (OSCA / PWD) and ID number only.
 * No photos of IDs are taken or stored.
 */
export type ScPwdEntry = { full_name: string; id_type: "OSCA" | "PWD"; id_number: string };
const BLANK: ScPwdEntry = { full_name: "", id_type: "OSCA", id_number: "" };

export function ScPwdCalculator({ booking, vatRegistered, busy, supabase, onApply }: {
  booking: Booking;
  vatRegistered: boolean;
  busy: boolean;
  supabase: SupabaseClient;
  onApply: (count: number, entries: ScPwdEntry[]) => Promise<boolean>;
}) {
  const totalGuests = booking.adults + booking.children;
  const [count, setCount] = useState(booking.sc_pwd_count);
  const [entries, setEntries] = useState<ScPwdEntry[]>(() => Array.from({ length: booking.sc_pwd_count }, () => ({ ...BLANK })));

  useEffect(() => {
    let active = true;
    supabase
      .from("booking_sc_pwd")
      .select("full_name, id_type, id_number")
      .eq("booking_id", booking.id)
      .order("created_at")
      .then(({ data }) => {
        if (!active || !data?.length) return;
        setEntries((prev) => prev.map((e, i) => (data[i] as ScPwdEntry | undefined) ?? e));
      });
    return () => {
      active = false;
    };
  }, [supabase, booking.id]);

  const gross = Number(booking.gross_room_total);
  const calc = computeScPwdDiscount({ roomTotal: gross, totalGuests, scPwdCount: count, vatRegistered });
  const entriesOk = entries.length === count
    && entries.every((e) => e.full_name.trim().length >= 2 && e.id_number.trim().length >= 3);

  function changeCount(next: number) {
    setCount(next);
    setEntries((prev) => Array.from({ length: next }, (_, i) => prev[i] ?? { ...BLANK }));
  }
  function update(i: number, patch: Partial<ScPwdEntry>) {
    setEntries((prev) => prev.map((e, j) => (j === i ? { ...e, ...patch } : e)));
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
      {entries.map((entry, i) => (
        <div key={i} className="space-y-1 rounded bg-stone-50 p-2">
          <input className="input" placeholder={`Guest ${i + 1} full name`} maxLength={120} value={entry.full_name}
            onChange={(e) => update(i, { full_name: e.target.value })} aria-label={`SC/PWD guest ${i + 1} name`} />
          <div className="grid grid-cols-[6rem_1fr] gap-1">
            <select className="input" value={entry.id_type} onChange={(e) => update(i, { id_type: e.target.value as ScPwdEntry["id_type"] })}
              aria-label={`SC/PWD guest ${i + 1} ID type`}>
              <option value="OSCA">OSCA</option>
              <option value="PWD">PWD</option>
            </select>
            <input className="input" placeholder={`${entry.id_type} ID number`} maxLength={40} value={entry.id_number}
              onChange={(e) => update(i, { id_number: e.target.value })} aria-label={`SC/PWD guest ${i + 1} ID number`} />
          </div>
        </div>
      ))}
      <dl className="space-y-0.5 rounded bg-stone-50 p-2 text-xs tabular-nums">
        <Line label={`Share: ${formatPeso(gross)} ÷ ${totalGuests} × ${count}`} value={calc.share} />
        <Line label={vatRegistered ? "VAT removed (÷ 1.12)" : "VAT removed (not VAT-registered)"} value={-calc.vatExemptDeduction} />
        <Line label="20% discount" value={-calc.scPwdDiscount} />
        <Line label="Room total after discount" value={calc.netTotal} bold />
      </dl>
      <button className="btn-secondary w-full" disabled={busy || (count > 0 && !entriesOk) || (count === booking.sc_pwd_count && count === 0)}
        onClick={() => onApply(count, entries.map((e) => ({ full_name: e.full_name.trim(), id_type: e.id_type, id_number: e.id_number.trim() })))}>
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
