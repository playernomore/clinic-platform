import { useMemo, useState } from "react";

import { rpcMessage, type Room } from "../lib/api";
import { addDays, manilaToday } from "../lib/dates";
import { navigate } from "../lib/router";
import { HK_DOT } from "../lib/status";
import { useLiveProperty } from "../lib/useLiveProperty";
import type { StaffContext } from "../components/StaffGate";
import { ChatShortcut } from "../components/StaffNav";

const LABEL: Record<Room["housekeeping_status"], string> = {
  dirty: "Dirty",
  inspecting: "Inspecting",
  maintenance: "Maintenance",
  clean: "Clean & ready",
};
const ORDER: Room["housekeeping_status"][] = ["dirty", "inspecting", "maintenance", "clean"];

/** `/housekeeping`: phone-first board; a tap updates the front desk live. */
export function Housekeeping(ctx: StaffContext) {
  const { supabase, property, roomTypes, role } = ctx;
  const today = manilaToday();
  const { rooms, bookings, loaded, error, reload } = useLiveProperty(supabase, property.id, today, addDays(today, 1));
  const [busyRoom, setBusyRoom] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const typeName = useMemo(() => new Map(roomTypes.map((t) => [t.id, t.name])), [roomTypes]);

  const sorted = useMemo(
    () => [...rooms].sort((a, b) => ORDER.indexOf(a.housekeeping_status) - ORDER.indexOf(b.housekeeping_status) || a.room_number.localeCompare(b.room_number, undefined, { numeric: true })),
    [rooms],
  );
  const occupied = new Set(bookings.filter((b) => b.status === "checked_in").map((b) => b.room_id));
  const arriving = new Set(bookings.filter((b) => b.status === "confirmed" && b.check_in_date === today).map((b) => b.room_id));
  const dirtyCount = rooms.filter((r) => r.housekeeping_status !== "clean").length;

  async function setStatus(room: Room, status: Room["housekeeping_status"]) {
    setBusyRoom(room.id);
    setActionError(null);
    const { error } = await supabase.rpc("set_room_status", { p_room_id: room.id, p_status: status });
    setBusyRoom(null);
    if (error) setActionError(rpcMessage(error));
    else await reload();
  }

  return (
    <div className="mx-auto min-h-screen max-w-xl pb-10">
      <header className="sticky top-0 z-10 flex items-center justify-between bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{property.name}</p>
          <h1 className="text-lg font-bold">Housekeeping · {dirtyCount} to do</h1>
        </div>
        <div className="flex gap-2">
          <ChatShortcut ctx={ctx} />
          {role !== "housekeeping" && <button className="btn-secondary" onClick={() => navigate("/frontdesk")}>Front desk</button>}
        </div>
      </header>

      {(error || actionError) && <p className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error ?? actionError}</p>}
      {!loaded && <p className="p-4 text-stone-500">Loading rooms…</p>}

      <ul className="space-y-3 p-4">
        {sorted.map((room) => (
          <li key={room.id} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
            <div className="flex items-center gap-3">
              <span className={`h-4 w-4 rounded-full ${HK_DOT[room.housekeeping_status]}`} />
              <div className="flex-1">
                <p className="text-xl font-bold">{room.room_number}</p>
                <p className="text-sm text-stone-500">{typeName.get(room.room_type_id)}</p>
              </div>
              <div className="text-right text-sm">
                <p className="font-semibold">{LABEL[room.housekeeping_status]}</p>
                {occupied.has(room.id) && <p className="text-xs text-sky-700">Guest in room</p>}
                {arriving.has(room.id) && <p className="text-xs font-semibold text-amber-700">Arrival today</p>}
              </div>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {room.housekeeping_status !== "clean" && (
                <button className="btn-primary col-span-3 py-3 text-base" disabled={busyRoom === room.id} onClick={() => setStatus(room, "clean")}>
                  Mark Clean &amp; Ready
                </button>
              )}
              {room.housekeeping_status !== "inspecting" && (
                <button className="btn-secondary" disabled={busyRoom === room.id} onClick={() => setStatus(room, "inspecting")}>Inspecting</button>
              )}
              {room.housekeeping_status !== "dirty" && (
                <button className="btn-secondary" disabled={busyRoom === room.id} onClick={() => setStatus(room, "dirty")}>Dirty</button>
              )}
              {room.housekeeping_status !== "maintenance" && (
                <button className="btn-secondary" disabled={busyRoom === room.id} onClick={() => setStatus(room, "maintenance")}>Maintenance</button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
