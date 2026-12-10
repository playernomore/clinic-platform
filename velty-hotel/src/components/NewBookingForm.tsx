import { useState, type FormEvent } from "react";

import { rpcMessage, type Booking, type Room } from "../lib/api";
import { addDays, formatDay } from "../lib/dates";
import { formatPeso, quoteStay } from "../lib/pricing";
import type { StaffContext } from "./StaffGate";

/** Walk-in or Facebook / Viber booking typed in at the desk (confirmed at once). */
export function NewBookingForm({ ctx, room, date, onClose, onCreated }: {
  ctx: StaffContext;
  room: Room;
  date: string;
  onClose: () => void;
  onCreated: (bookingId: string) => void;
}) {
  const roomType = ctx.roomTypes.find((t) => t.id === room.room_type_id);
  const [nights, setNights] = useState(1);
  const [adults, setAdults] = useState(Math.min(2, roomType?.max_capacity ?? 2));
  const [children, setChildren] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const checkOut = addDays(date, nights);
  const quote = roomType
    ? quoteStay({ ...roomType, weekday_rate: Number(roomType.weekday_rate), weekend_rate: Number(roomType.weekend_rate), extra_pax_rate: Number(roomType.extra_pax_rate) }, date, checkOut, adults, children)
    : null;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const { data, error } = await ctx.supabase.rpc("create_frontdesk_booking", {
      p_room_id: room.id,
      p_check_in: date,
      p_check_out: checkOut,
      p_adults: adults,
      p_children: children,
      p_guest_name: String(form.get("guest_name") ?? ""),
      p_guest_phone: String(form.get("guest_phone") ?? ""),
      p_source: String(form.get("source") ?? "walk_in"),
      p_amount_paid: Number(form.get("amount_paid") || 0),
    });
    setBusy(false);
    if (error) return setError(rpcMessage(error));
    onCreated((data as Booking).id);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <form onSubmit={submit} className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold">New booking · {room.room_number}</h2>
            <p className="text-sm text-stone-500">{roomType?.name} · from {formatDay(date, { weekday: "short", month: "short", day: "numeric" })}</p>
          </div>
          <button type="button" className="text-stone-400" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Num label="Nights" value={nights} min={1} max={30} onChange={setNights} />
          <Num label="Adults" value={adults} min={1} max={roomType?.max_capacity ?? 20} onChange={setAdults} />
          <Num label="Children" value={children} min={0} max={roomType?.max_capacity ?? 20} onChange={setChildren} />
        </div>
        <div>
          <label className="label" htmlFor="nb-name">Guest name</label>
          <input id="nb-name" name="guest_name" className="input" required minLength={2} maxLength={120} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label" htmlFor="nb-phone">Mobile</label>
            <input id="nb-phone" name="guest_phone" className="input" inputMode="tel" />
          </div>
          <div>
            <label className="label" htmlFor="nb-source">Source</label>
            <select id="nb-source" name="source" className="input" defaultValue="walk_in">
              <option value="walk_in">Walk-in</option>
              <option value="fb_viber">Facebook / Viber</option>
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="nb-paid">Amount paid now</label>
          <input id="nb-paid" name="amount_paid" className="input" inputMode="decimal" defaultValue="0" />
        </div>
        {quote && (
          <p className={`text-sm ${quote.overCapacity ? "text-red-700" : "text-stone-700"}`}>
            {quote.overCapacity ? "Too many guests for this room." : `Room total ${formatPeso(quote.total)} until ${formatDay(checkOut)}`}
          </p>
        )}
        {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-800">{error}</p>}
        <button className="btn-primary w-full" disabled={busy || !!quote?.overCapacity}>{busy ? "Saving…" : "Save booking"}</button>
      </form>
    </div>
  );
}

function Num({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const id = `nb-${label.toLowerCase()}`;
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} type="number" className="input" min={min} max={max} value={value}
        onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || min)))} />
    </div>
  );
}
