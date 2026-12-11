import { useMemo, useState } from "react";

import type { Booking, Room } from "../lib/api";
import { addDays, formatDay, manilaToday } from "../lib/dates";
import { isWeekendNight } from "../lib/pricing";
import { navigate } from "../lib/router";
import { useLiveProperty } from "../lib/useLiveProperty";
import { BookingPanel } from "../components/BookingPanel";
import { NewBookingForm } from "../components/NewBookingForm";
import type { StaffContext } from "../components/StaffGate";
import { ChatShortcut } from "../components/StaffNav";
import { HK_DOT, STATUS_STYLE } from "../lib/status";

const DAYS = 14;

/** `/frontdesk`: tape chart of rooms × dates, with the booking folio on the side. */
export function FrontDesk(ctx: StaffContext) {
  const { supabase, property, roomTypes, session } = ctx;
  const today = manilaToday();
  const [start, setStart] = useState(addDays(today, -1));
  const end = addDays(start, DAYS);
  const { rooms, bookings, loaded, error, reload } = useLiveProperty(supabase, property.id, start, end);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newAt, setNewAt] = useState<{ room: Room; date: string } | null>(null);

  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => addDays(start, i)), [start]);
  const typeName = useMemo(() => new Map(roomTypes.map((t) => [t.id, t.name])), [roomTypes]);
  const byRoom = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of bookings) if (b.room_id) map.set(b.room_id, [...(map.get(b.room_id) ?? []), b]);
    return map;
  }, [bookings]);
  const selected = bookings.find((b) => b.id === selectedId) ?? null;
  const pending = bookings.filter((b) => b.status === "pending_deposit").length;
  const arrivals = bookings.filter((b) => b.check_in_date === today && b.status === "confirmed").length;
  const departures = bookings.filter((b) => b.check_out_date === today && b.status === "checked_in").length;

  return (
    <div className="min-h-screen">
      <header className="flex flex-wrap items-center gap-3 border-b border-stone-200 bg-white px-4 py-3">
        <div className="mr-auto">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{property.name}</p>
          <h1 className="text-lg font-bold">Front desk</h1>
        </div>
        <Stat label="Deposits to verify" value={pending} tone="amber" />
        <Stat label="Arrivals today" value={arrivals} tone="sky" />
        <Stat label="Departures today" value={departures} tone="brand" />
        <button className="btn-secondary" onClick={() => navigate("/frontdesk/housekeeping")}>Housekeeping</button>
        <ChatShortcut ctx={ctx} />
        {(ctx.role === "owner" || ctx.role === "manager") && (
          <>
            <button className="btn-secondary" onClick={() => navigate("/frontdesk/setup")}>Rooms &amp; rates</button>
            <button className="btn-secondary" onClick={() => navigate("/frontdesk/reports")}>DOT report</button>
          </>
        )}
        {ctx.role === "owner" && <button className="btn-secondary" onClick={() => navigate("/frontdesk/billing")}>Billing</button>}
        <button className="btn-secondary" onClick={() => supabase.auth.signOut()} title={session.user.email ?? ""}>Sign out</button>
      </header>

      <div className="flex items-center gap-2 px-4 py-3">
        <button className="btn-secondary" onClick={() => setStart(addDays(start, -7))} aria-label="Previous week">←</button>
        <button className="btn-secondary" onClick={() => setStart(addDays(today, -1))}>Today</button>
        <button className="btn-secondary" onClick={() => setStart(addDays(start, 7))} aria-label="Next week">→</button>
        <input type="date" className="input w-auto" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} />
        <p className="ml-auto hidden text-xs text-stone-500 md:block">Click an empty cell to add a walk-in or Facebook / Viber booking.</p>
      </div>

      {error && <p className="mx-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      <div className="flex gap-4 px-4 pb-8">
        <div className="min-w-0 flex-1 overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-stone-200">
          <div className="min-w-[900px]">
            <div className="grid border-b border-stone-200 text-xs" style={{ gridTemplateColumns: `140px repeat(${DAYS}, minmax(0, 1fr))` }}>
              <div className="p-2 font-semibold text-stone-500">Room</div>
              {days.map((d) => (
                <div key={d} className={`border-l border-stone-100 p-2 text-center ${d === today ? "bg-brand-50 font-bold text-brand-900" : isWeekendNight(d) ? "bg-amber-50/60" : ""}`}>
                  <div className="uppercase text-stone-500">{formatDay(d, { weekday: "short" })}</div>
                  <div>{formatDay(d)}</div>
                </div>
              ))}
            </div>

            {!loaded && <p className="p-4 text-sm text-stone-500">Loading rooms…</p>}
            {loaded && rooms.length === 0 && <p className="p-4 text-sm text-stone-500">No rooms yet. Add room types and rooms in Supabase.</p>}

            {rooms.map((room) => (
              <div key={room.id} className="grid h-14 border-b border-stone-100" style={{ gridTemplateColumns: `140px repeat(${DAYS}, minmax(0, 1fr))` }}>
                <div className="row-start-1 flex items-center gap-2 px-2" style={{ gridColumn: 1 }}>
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${HK_DOT[room.housekeeping_status]}`} title={room.housekeeping_status} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {room.room_number}
                      {room.ical_last_error && (
                        <span className="ml-1 cursor-help text-amber-600" title={`Calendar sync: ${room.ical_last_error}`}>⚠</span>
                      )}
                    </p>
                    <p className="truncate text-[11px] text-stone-500">{typeName.get(room.room_type_id)}</p>
                  </div>
                </div>
                {days.map((d, i) => (
                  <button key={d} aria-label={`New booking ${room.room_number} ${d}`}
                    className={`row-start-1 border-l border-stone-100 hover:bg-brand-50 ${d === today ? "bg-brand-50/50" : ""}`}
                    style={{ gridColumn: i + 2 }} onClick={() => setNewAt({ room, date: d })} />
                ))}
                {(byRoom.get(room.id) ?? []).map((b) => {
                  const from = Math.max(dayIndex(start, b.check_in_date), 0);
                  const to = Math.min(dayIndex(start, b.check_out_date), DAYS);
                  if (to <= 0 || from >= DAYS) return null;
                  const style = STATUS_STYLE[b.status];
                  return (
                    <button key={b.id} onClick={() => setSelectedId(b.id)}
                      className={`row-start-1 z-10 mx-0.5 my-2 truncate rounded-md px-2 text-left text-xs font-semibold ring-1 ${style.bar} ${selectedId === b.id ? "outline-2 outline-offset-1 outline-stone-900" : ""}`}
                      style={{ gridColumn: `${from + 2} / ${to + 2}` }} title={`${b.guest_name} · ${style.label}`}>
                      {b.guest_name ?? "Guest"}
                      {b.sc_pwd_count > 0 && " · SC/PWD"}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <Legend />
        </div>

        {selected && (
          <aside className="w-full max-w-sm shrink-0">
            <BookingPanel key={selected.id} ctx={ctx} booking={selected}
              roomNumber={rooms.find((r) => r.id === selected.room_id)?.room_number ?? "Unassigned"}
              roomTypeName={typeName.get(selected.room_type_id ?? "") ?? ""}
              onClose={() => setSelectedId(null)} onChanged={reload} />
          </aside>
        )}
      </div>

      {newAt && (
        <NewBookingForm ctx={ctx} room={newAt.room} date={newAt.date} onClose={() => setNewAt(null)}
          onCreated={(id) => { setNewAt(null); setSelectedId(id); void reload(); }} />
      )}
    </div>
  );
}

function dayIndex(start: string, date: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
}

function Stat({ label, value, tone }: { label: string; value: number; tone: "amber" | "sky" | "brand" }) {
  const colors = { amber: "bg-amber-50 text-amber-900", sky: "bg-sky-50 text-sky-900", brand: "bg-brand-50 text-brand-900" }[tone];
  return (
    <div className={`rounded-lg px-3 py-1.5 text-center ${colors}`}>
      <p className="text-lg font-bold leading-tight">{value}</p>
      <p className="text-[11px]">{label}</p>
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap gap-4 border-t border-stone-100 p-3 text-xs text-stone-600">
      {(["pending_deposit", "confirmed", "checked_in", "checked_out"] as const).map((s) => (
        <span key={s} className="flex items-center gap-1.5">
          <span className={`inline-block h-3 w-5 rounded ring-1 ${STATUS_STYLE[s].bar}`} /> {STATUS_STYLE[s].label}
        </span>
      ))}
      <span className="ml-auto flex items-center gap-3">
        {(Object.keys(HK_DOT) as Room["housekeeping_status"][]).map((k) => (
          <span key={k} className="flex items-center gap-1"><span className={`h-2 w-2 rounded-full ${HK_DOT[k]}`} /> {k}</span>
        ))}
      </span>
    </div>
  );
}
