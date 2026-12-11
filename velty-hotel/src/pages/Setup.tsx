import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";

import type { Room } from "../lib/api";
import { apiUrl } from "../lib/api";
import { photoUrl, shrinkPhoto } from "../lib/photos";
import { formatPeso } from "../lib/pricing";
import { navigate } from "../lib/router";
import type { StaffContext } from "../components/StaffGate";
import { WifiSettings } from "../components/WifiSettings";

type SetupRoomType = {
  id: string;
  name: string;
  base_capacity: number;
  max_capacity: number;
  weekday_rate: number;
  weekend_rate: number;
  extra_pax_rate: number;
  ical_export_token: string | null;
  photos_r2_keys: string[] | null;
};

type SetupData = { types: SetupRoomType[]; rooms: Room[]; maxRooms: number };

/** Postgres / PostgREST errors from setup writes, in plain words. */
function setupMessage(error: { code?: string; message?: string }): string {
  if (error.message === "room_limit_reached") return "You've reached the number of rooms on your plan. Ask VELTY Solutions to raise it.";
  if (error.code === "23505") return "That name or room number is already used.";
  if (error.code === "23503") return "It's still in use (rooms or bookings point to it), so it can't be deleted.";
  if (error.code === "23514") return "Check the values: capacities must be at least 1 (max ≥ base), rates 0 or more, import links must start with https://.";
  if (error.code === "42501") return "Only owners and managers can change the setup.";
  return error.message ?? "Couldn't save.";
}

/** `/setup`: owners and managers maintain room types, rates, rooms and calendar links. */
export function Setup({ supabase, session, property, role, refreshPayload }: StaffContext) {
  const allowed = role === "owner" || role === "manager";
  const [data, setData] = useState<SetupData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchData = useCallback(async (): Promise<SetupData | { error: string }> => {
    const [types, rooms, prop] = await Promise.all([
      supabase
        .from("room_types")
        .select("id, name, base_capacity, max_capacity, weekday_rate, weekend_rate, extra_pax_rate, ical_export_token, photos_r2_keys")
        .eq("property_id", property.id)
        .order("weekday_rate"),
      supabase.from("rooms").select("*").eq("property_id", property.id).order("room_number"),
      supabase.from("properties").select("max_rooms").eq("id", property.id).single(),
    ]);
    const failure = types.error ?? rooms.error ?? prop.error;
    if (failure) return { error: setupMessage(failure) };
    return { types: types.data as SetupRoomType[], rooms: rooms.data as Room[], maxRooms: (prop.data?.max_rooms as number | undefined) ?? 0 };
  }, [supabase, property.id]);

  const apply = useCallback((r: SetupData | { error: string }) => {
    if ("error" in r) setError(r.error);
    else setData(r);
  }, []);

  useEffect(() => {
    if (allowed) fetchData().then(apply);
  }, [allowed, fetchData, apply]);

  /** Runs a write, then reloads this page and the app's cached room types. */
  async function save(write: () => PromiseLike<{ error: { code?: string; message?: string } | null }>, done: string) {
    setError(null);
    setNotice(null);
    const { error } = await write();
    if (error) {
      setError(setupMessage(error));
      return false;
    }
    setNotice(done);
    apply(await fetchData());
    await refreshPayload();
    return true;
  }

  if (!allowed) {
    return <p className="m-6 rounded-lg bg-amber-50 p-3 text-sm">Only owners and managers can change rooms and rates.</p>;
  }

  return (
    <div className="mx-auto min-h-screen max-w-4xl space-y-6 p-4 pb-16">
      <header className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{property.name}</p>
          <h1 className="text-lg font-bold">Rooms &amp; rates</h1>
        </div>
        <button className="btn-secondary" onClick={() => navigate("/frontdesk")}>Front desk</button>
      </header>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{notice}</p>}
      {!data && !error && <p className="text-stone-500">Loading…</p>}

      {data && (
        <>
          <section className="space-y-3">
            <h2 className="font-semibold">Room types</h2>
            <p className="text-sm text-stone-600">
              Sun–Thu nights use the weekday rate, Fri–Sat nights the weekend rate. Extra-guest rate applies per night above the base capacity.
            </p>
            {data.types.map((t) => (
              <RoomTypeEditor key={t.id} type={t} roomCount={data.rooms.filter((r) => r.room_type_id === t.id).length}
                photos={<PhotoStrip roomType={t} token={session.access_token} onError={setError}
                  onChanged={async () => { apply(await fetchData()); await refreshPayload(); }} />}
                onSave={(patch) => save(() => supabase.from("room_types").update(patch).eq("id", t.id), `${patch.name} saved.`)}
                onDelete={() => save(() => supabase.from("room_types").delete().eq("id", t.id), `${t.name} deleted.`)}
                onRotate={() => save(() => supabase.rpc("rotate_ical_export_token", { p_room_type_id: t.id }),
                  `New calendar link for ${t.name}. Update it on Airbnb / Agoda / Booking.com; the old one has stopped working.`)} />
            ))}
            <RoomTypeEditor type={null} roomCount={0}
              onSave={(patch) => save(() => supabase.from("room_types").insert({ ...patch, property_id: property.id }), `${patch.name} added.`)} />
          </section>

          <section className="space-y-3">
            <h2 className="font-semibold">Rooms · {data.rooms.length} of {data.maxRooms} on your plan</h2>
            {data.types.length === 0 ? (
              <p className="text-sm text-stone-600">Add a room type first.</p>
            ) : (
              <div className="divide-y divide-stone-100 rounded-xl bg-white shadow-sm ring-1 ring-stone-200">
                {data.rooms.map((r) => (
                  <RoomEditor key={r.id} room={r} types={data.types} icalEnabled={property.has_ical_sync}
                    onSave={(patch) => save(() => supabase.from("rooms").update(patch).eq("id", r.id), `Room ${patch.room_number} saved.`)}
                    onDelete={() => save(() => supabase.from("rooms").delete().eq("id", r.id), `Room ${r.room_number} deleted.`)} />
                ))}
                {data.rooms.length < data.maxRooms && (
                  <RoomEditor room={null} types={data.types} icalEnabled={property.has_ical_sync}
                    onSave={(patch) => save(() => supabase.from("rooms").insert({ ...patch, property_id: property.id }), `Room ${patch.room_number} added.`)} />
                )}
              </div>
            )}
          </section>

          <WifiSettings supabase={supabase} property={property} />
        </>
      )}
    </div>
  );
}

type TypePatch = Omit<SetupRoomType, "id" | "ical_export_token" | "photos_r2_keys">;

function RoomTypeEditor({ type, roomCount, photos, onSave, onDelete, onRotate }: {
  type: SetupRoomType | null;
  roomCount: number;
  photos?: ReactNode;
  onSave: (patch: TypePatch) => Promise<boolean>;
  onDelete?: () => void;
  onRotate?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const exportUrl = type?.ical_export_token ? `${window.location.origin}/api/ical/${type.ical_export_token}.ics` : null;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const num = (k: string) => Number(f.get(k));
    setBusy(true);
    const ok = await onSave({
      name: String(f.get("name") ?? "").trim(),
      base_capacity: num("base_capacity"),
      max_capacity: num("max_capacity"),
      weekday_rate: num("weekday_rate"),
      weekend_rate: num("weekend_rate"),
      extra_pax_rate: num("extra_pax_rate"),
    });
    setBusy(false);
    if (ok && !type) form.reset();
  }

  async function copy() {
    if (!exportUrl) return;
    await navigator.clipboard.writeText(exportUrl);
    setCopied(true);
  }

  const id = type?.id ?? "new";
  return (
    <form onSubmit={submit} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
      <div className="grid gap-3 sm:grid-cols-7">
        <Field id={`${id}-name`} label={type ? "Name" : "New room type"} className="sm:col-span-2">
          <input id={`${id}-name`} name="name" className="input" required maxLength={80} defaultValue={type?.name} placeholder="Deluxe Sea View" />
        </Field>
        <Field id={`${id}-base`} label="Base guests">
          <input id={`${id}-base`} name="base_capacity" type="number" min={1} max={50} className="input" required defaultValue={type?.base_capacity ?? 2} />
        </Field>
        <Field id={`${id}-max`} label="Max guests">
          <input id={`${id}-max`} name="max_capacity" type="number" min={1} max={50} className="input" required defaultValue={type?.max_capacity ?? 3} />
        </Field>
        <Field id={`${id}-wd`} label="Sun–Thu rate">
          <input id={`${id}-wd`} name="weekday_rate" type="number" min={0} step="0.01" className="input" required defaultValue={type?.weekday_rate} />
        </Field>
        <Field id={`${id}-we`} label="Fri–Sat rate">
          <input id={`${id}-we`} name="weekend_rate" type="number" min={0} step="0.01" className="input" required defaultValue={type?.weekend_rate} />
        </Field>
        <Field id={`${id}-xp`} label="Extra guest / night">
          <input id={`${id}-xp`} name="extra_pax_rate" type="number" min={0} step="0.01" className="input" required defaultValue={type?.extra_pax_rate ?? 0} />
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button className="btn-primary" disabled={busy}>{type ? "Save" : "Add room type"}</button>
        {type && onDelete && (
          <button type="button" className="btn-danger" disabled={busy || roomCount > 0}
            title={roomCount > 0 ? "Move or delete its rooms first" : undefined}
            onClick={() => window.confirm(`Delete ${type.name}?`) && onDelete()}>
            Delete
          </button>
        )}
        {type && <span className="text-xs text-stone-500">{roomCount} room{roomCount === 1 ? "" : "s"} · from {formatPeso(type.weekday_rate)}</span>}
      </div>
      {photos}
      {exportUrl && (
        <div className="mt-3 rounded-lg bg-stone-50 p-3 text-xs">
          <p className="font-semibold text-stone-700">Calendar export link (paste into Airbnb / Agoda / Booking.com)</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-white px-2 py-1 ring-1 ring-stone-200">{exportUrl}</code>
            <button type="button" className="btn-secondary px-3 py-1" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
            <button type="button" className="btn-secondary px-3 py-1"
              onClick={() => window.confirm("Make a new link? The current one stops working right away.") && onRotate?.()}>
              New link
            </button>
          </div>
        </div>
      )}
    </form>
  );
}

type RoomPatch = { room_number: string; room_type_id: string; ical_import_url: string | null };

function RoomEditor({ room, types, icalEnabled, onSave, onDelete }: {
  room: Room | null;
  types: SetupRoomType[];
  icalEnabled: boolean;
  onSave: (patch: RoomPatch) => Promise<boolean>;
  onDelete?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const id = room?.id ?? "new-room";

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const url = String(f.get("ical_import_url") ?? "").trim();
    setBusy(true);
    const ok = await onSave({
      room_number: String(f.get("room_number") ?? "").trim(),
      room_type_id: String(f.get("room_type_id")),
      ical_import_url: icalEnabled ? url || null : room?.ical_import_url ?? null,
    });
    setBusy(false);
    if (ok && !room) form.reset();
  }

  return (
    <form onSubmit={submit} className="grid items-end gap-3 p-4 sm:grid-cols-12">
      <Field id={`${id}-no`} label={room ? "Room" : "New room"} className="sm:col-span-2">
        <input id={`${id}-no`} name="room_number" className="input" required maxLength={40} defaultValue={room?.room_number} placeholder="101 or Villa A" />
      </Field>
      <Field id={`${id}-type`} label="Type" className="sm:col-span-3">
        <select id={`${id}-type`} name="room_type_id" className="input" defaultValue={room?.room_type_id ?? types[0]?.id}>
          {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </Field>
      <Field id={`${id}-ical`} label="OTA calendar import link" className="sm:col-span-5">
        <input id={`${id}-ical`} name="ical_import_url" type="url" pattern="https://.*" className="input" disabled={!icalEnabled}
          defaultValue={room?.ical_import_url ?? ""} placeholder={icalEnabled ? "https://www.airbnb.com/calendar/ical/….ics" : "iCal sync add-on is off"} />
        {room?.ical_last_error && <p className="mt-1 text-xs text-amber-700">⚠ {room.ical_last_error}</p>}
        {room?.ical_last_synced_at && !room.ical_last_error && (
          <p className="mt-1 text-xs text-stone-500">Synced {new Date(room.ical_last_synced_at).toLocaleString("en-PH", { timeZone: "Asia/Manila" })}</p>
        )}
      </Field>
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn-primary flex-1" disabled={busy}>{room ? "Save" : "Add"}</button>
        {room && onDelete && (
          <button type="button" className="btn-danger px-3" disabled={busy} aria-label={`Delete room ${room.room_number}`}
            onClick={() => window.confirm(`Delete room ${room.room_number}?`) && onDelete()}>✕</button>
        )}
      </div>
    </form>
  );
}

function Field({ id, label, className = "", children }: { id: string; label: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <label className="label" htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

/** Up to 8 photos per room type, shown on the public booking page in this order. */
function PhotoStrip({ roomType, token, onChanged, onError }: {
  roomType: SetupRoomType;
  token: string;
  onChanged: () => Promise<void>;
  onError: (message: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const keys = roomType.photos_r2_keys ?? [];

  async function upload(files: FileList) {
    setBusy(true);
    onError(null);
    for (const file of Array.from(files).slice(0, 8 - keys.length)) {
      const body = new FormData();
      body.set("room_type_id", roomType.id);
      body.set("file", await shrinkPhoto(file), file.name);
      const res = await fetch(apiUrl("/api/room-photo"), { method: "POST", headers: { authorization: `Bearer ${token}` }, body });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        onError(data.error ?? "Couldn't upload the photo.");
        break;
      }
    }
    setBusy(false);
    await onChanged();
  }

  async function remove(key: string) {
    if (!window.confirm("Remove this photo?")) return;
    setBusy(true);
    const res = await fetch(apiUrl(`/api/room-photo?key=${encodeURIComponent(key)}`), {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
    });
    setBusy(false);
    if (!res.ok) onError("Couldn't remove the photo.");
    await onChanged();
  }

  return (
    <div className="mt-3">
      <p className="label">Photos ({keys.length}/8) · first one is the cover</p>
      <div className="flex flex-wrap gap-2">
        {keys.map((key) => (
          <div key={key} className="relative h-20 w-28 overflow-hidden rounded-lg ring-1 ring-stone-200">
            {/* eslint-disable-next-line @next/next/no-img-element -- root repo lint; this is a Vite app */}
            <img src={photoUrl(key)} alt="" className="h-full w-full object-cover" loading="lazy" />
            <button type="button" aria-label="Remove photo" disabled={busy} onClick={() => remove(key)}
              className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 text-xs text-white hover:bg-black/80">✕</button>
          </div>
        ))}
        {keys.length < 8 && (
          <label className={`flex h-20 w-28 cursor-pointer items-center justify-center rounded-lg border-2 border-dashed border-stone-300 text-xs text-stone-500 hover:border-brand-600 ${busy ? "pointer-events-none opacity-50" : ""}`}>
            {busy ? "Uploading…" : "+ Add photos"}
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only"
              onChange={(e) => {
                const files = e.target.files;
                if (files?.length) void upload(files);
                e.target.value = "";
              }} />
          </label>
        )}
      </div>
    </div>
  );
}
