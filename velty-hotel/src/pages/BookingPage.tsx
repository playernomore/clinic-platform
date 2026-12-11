import { useMemo, useState, type FormEvent, type ReactNode } from "react";

import { apiUrl, type PropertyPayload } from "../lib/api";
import { addDays, daysBetween, formatDay, manilaToday } from "../lib/dates";
import { formatPeso, quoteStay } from "../lib/pricing";
import { Turnstile } from "../components/Turnstile";
import { photoUrl } from "../lib/photos";

type AvailableType = {
  room_type_id: string;
  name: string;
  base_capacity: number;
  max_capacity: number;
  weekday_rate: number;
  weekend_rate: number;
  extra_pax_rate: number;
  rooms_free: number;
  gross_total: number | null;
  photos_r2_keys: string[] | null;
};

type Search = { checkIn: string; checkOut: string; adults: number; children: number };
type Confirmation = { bookingCode: string; total: number; depositDue: number; checkIn: string; checkOut: string };

const TYPE_LABEL = { hotel: "Hotel", resort: "Beach resort", transient: "Transient house" } as const;

/** `/`: the property's 0%-commission direct booking page. */
export function BookingPage({ payload }: { payload: PropertyPayload }) {
  const { property } = payload;
  const today = manilaToday();
  const [form, setForm] = useState<Search>({ checkIn: addDays(today, 1), checkOut: addDays(today, 2), adults: 2, children: 0 });
  const [search, setSearch] = useState<Search | null>(null);
  const [results, setResults] = useState<AvailableType[] | null>(null);
  const [selected, setSelected] = useState<AvailableType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  async function checkAvailability(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSelected(null);
    if (daysBetween(form.checkIn, form.checkOut) < 1) {
      setError("Check-out must be after check-in.");
      return;
    }
    setBusy(true);
    const qs = new URLSearchParams({
      check_in: form.checkIn,
      check_out: form.checkOut,
      adults: String(form.adults),
      children: String(form.children),
    });
    try {
      const res = await fetch(apiUrl(`/api/availability?${qs}`));
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Could not check availability.");
      setResults(body.roomTypes as AvailableType[]);
      setSearch({ ...form });
    } catch (err) {
      setError((err as Error).message);
      setResults(null);
    } finally {
      setBusy(false);
    }
  }

  if (confirmation) {
    return (
      <Shell payload={payload}>
        <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-700">Booking received</p>
          <h2 className="mt-1 text-3xl font-bold tracking-tight">{confirmation.bookingCode}</h2>
          <p className="mt-3 text-stone-700">
            {formatDay(confirmation.checkIn, { weekday: "short", month: "short", day: "numeric" })} to{" "}
            {formatDay(confirmation.checkOut, { weekday: "short", month: "short", day: "numeric" })} · total{" "}
            {formatPeso(confirmation.total)}
          </p>
          <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            We&apos;re holding your room while the front desk checks your deposit screenshot. You&apos;ll hear from{" "}
            {property.name} once it&apos;s verified. Keep your booking code.
          </p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell payload={payload}>
      <form onSubmit={checkAvailability} className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200 sm:grid-cols-5">
        <div className="sm:col-span-1">
          <label className="label" htmlFor="ci">Check-in</label>
          <input id="ci" type="date" className="input" min={today} value={form.checkIn}
            onChange={(e) => setForm((f) => ({ ...f, checkIn: e.target.value, checkOut: f.checkOut <= e.target.value ? addDays(e.target.value, 1) : f.checkOut }))} required />
        </div>
        <div className="sm:col-span-1">
          <label className="label" htmlFor="co">Check-out</label>
          <input id="co" type="date" className="input" min={addDays(form.checkIn, 1)} max={addDays(form.checkIn, 30)} value={form.checkOut}
            onChange={(e) => setForm((f) => ({ ...f, checkOut: e.target.value }))} required />
        </div>
        <Counter label="Adults" value={form.adults} min={1} max={20} onChange={(adults) => setForm((f) => ({ ...f, adults }))} />
        <Counter label="Children" value={form.children} min={0} max={20} onChange={(children) => setForm((f) => ({ ...f, children }))} />
        <div className="flex items-end">
          <button className="btn-primary w-full" disabled={busy}>{busy ? "Checking…" : "Check availability"}</button>
        </div>
      </form>

      {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {results && search && (
        <section className="mt-6 space-y-4">
          {results.length === 0 && <p className="text-stone-600">No rooms are set up yet.</p>}
          {results.map((rt) => (
            <RoomTypeCard key={rt.room_type_id} rt={rt} search={search} selected={selected?.room_type_id === rt.room_type_id}
              onSelect={() => setSelected(rt)} />
          ))}
        </section>
      )}

      {selected && search && selected.gross_total !== null && (
        <GuestForm payload={payload} roomType={selected} search={search} onDone={setConfirmation} />
      )}
    </Shell>
  );
}

function Shell({ payload, children }: { payload: PropertyPayload; children: ReactNode }) {
  const { property } = payload;
  return (
    <div className="min-h-screen">
      <header className="bg-gradient-to-br from-brand-700 to-brand-900 px-4 pb-16 pt-10 text-white">
        <div className="mx-auto max-w-4xl">
          <p className="text-sm font-medium uppercase tracking-widest text-brand-100">{TYPE_LABEL[property.property_type]}</p>
          <h1 className="mt-1 text-4xl font-bold tracking-tight">{property.name}</h1>
          {property.address && <p className="mt-2 text-brand-100">{property.address}</p>}
          <p className="mt-4 inline-block rounded-full bg-white/15 px-3 py-1 text-sm">
            Book direct · 0% booking-site commission · check-in {property.check_in_time?.slice(0, 5) ?? "14:00"}, check-out{" "}
            {property.check_out_time?.slice(0, 5) ?? "12:00"}
          </p>
        </div>
      </header>
      <main className="mx-auto -mt-10 max-w-4xl px-4 pb-16">{children}</main>
      <footer className="pb-8 text-center text-xs text-stone-400">
        Powered by{" "}
        <a href="https://veltysolutions.com" className="hover:underline" rel="noopener">
          VELTY Solutions
        </a>
      </footer>
    </div>
  );
}

function Counter({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex items-center rounded-lg border border-stone-300 bg-white">
        <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} className="px-3 py-2 text-lg disabled:opacity-30" disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
        <span className="flex-1 text-center text-sm font-semibold">{value}</span>
        <button type="button" aria-label={`More ${label.toLowerCase()}`} className="px-3 py-2 text-lg disabled:opacity-30" disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
      </div>
    </div>
  );
}

function RoomTypeCard({ rt, search, selected, onSelect }: { rt: AvailableType; search: Search; selected: boolean; onSelect: () => void }) {
  const quote = useMemo(
    () => quoteStay({ ...rt, weekday_rate: Number(rt.weekday_rate), weekend_rate: Number(rt.weekend_rate), extra_pax_rate: Number(rt.extra_pax_rate) },
      search.checkIn, search.checkOut, search.adults, search.children),
    [rt, search],
  );
  const fits = rt.gross_total !== null;
  const soldOut = rt.rooms_free === 0;
  return (
    <article className={`overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ${selected ? "ring-2 ring-brand-600" : "ring-stone-200"}`}>
      {(rt.photos_r2_keys?.length ?? 0) > 0 && <Gallery keys={rt.photos_r2_keys!} name={rt.name} />}
      <div className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold">{rt.name}</h3>
          <p className="text-sm text-stone-600">
            Good for {rt.base_capacity}, up to {rt.max_capacity} guests
            {Number(rt.extra_pax_rate) > 0 && ` · extra guest ${formatPeso(rt.extra_pax_rate)}/night`}
          </p>
          <p className="mt-2 text-sm">
            Sun–Thu <strong>{formatPeso(rt.weekday_rate)}</strong> · Fri–Sat <strong>{formatPeso(rt.weekend_rate)}</strong> per night
          </p>
        </div>
        <div className="text-right">
          {fits ? (
            <>
              <p className="text-2xl font-bold">{formatPeso(rt.gross_total)}</p>
              <p className="text-xs text-stone-500">{quote.nights.length} night{quote.nights.length === 1 ? "" : "s"}, VAT included</p>
            </>
          ) : (
            <p className="text-sm text-stone-500">Too many guests for this room</p>
          )}
          <p className={`mt-1 text-xs font-semibold ${soldOut ? "text-red-700" : "text-brand-700"}`}>
            {soldOut ? "Sold out for these dates" : `${rt.rooms_free} left`}
          </p>
          <button className="btn-primary mt-3" disabled={!fits || soldOut} onClick={onSelect}>
            {selected ? "Selected" : "Book this room"}
          </button>
        </div>
      </div>
      {fits && quote.nights.length > 1 && (
        <ul className="mt-3 flex flex-wrap gap-2 text-xs text-stone-600">
          {quote.nights.map((n) => (
            <li key={n.date} className={`rounded px-2 py-1 ${n.weekend ? "bg-amber-50" : "bg-stone-100"}`}>
              {formatDay(n.date, { weekday: "short", day: "numeric" })} {formatPeso(n.amount)}
            </li>
          ))}
        </ul>
      )}
      </div>
    </article>
  );
}

function Gallery({ keys, name }: { keys: string[]; name: string }) {
  const [index, setIndex] = useState(0);
  const current = keys[Math.min(index, keys.length - 1)];
  return (
    <div>
      {/* eslint-disable-next-line @next/next/no-img-element -- root repo lint; this is a Vite app */}
      <img src={photoUrl(current)} alt={`${name}, photo ${index + 1} of ${keys.length}`} className="aspect-[16/9] max-h-80 w-full bg-stone-100 object-cover sm:aspect-[21/9]" />
      {keys.length > 1 && (
        <div className="flex gap-2 overflow-x-auto px-5 pt-3">
          {keys.map((k, i) => (
            <button key={k} type="button" onClick={() => setIndex(i)} aria-label={`Show photo ${i + 1}`}
              className={`h-12 w-16 shrink-0 overflow-hidden rounded-md ring-2 ${i === index ? "ring-brand-600" : "ring-transparent opacity-70 hover:opacity-100"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- root repo lint; this is a Vite app */}
              <img src={photoUrl(k)} alt="" className="h-full w-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function GuestForm({ payload, roomType, search, onDone }: {
  payload: PropertyPayload;
  roomType: AvailableType;
  search: Search;
  onDone: (c: Confirmation) => void;
}) {
  const { property } = payload;
  const total = Number(roomType.gross_total);
  const deposit = Math.round(total * property.deposit_percent) / 100;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const needsCaptcha = !!payload.turnstileSiteKey;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const data = new FormData(e.currentTarget);
    const file = data.get("deposit_receipt");
    if (!(file instanceof File) || file.size === 0) {
      setError("Please attach your deposit screenshot.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError("The screenshot must be under 8 MB.");
      return;
    }
    data.set("room_type_id", roomType.room_type_id);
    data.set("check_in", search.checkIn);
    data.set("check_out", search.checkOut);
    data.set("adults", String(search.adults));
    data.set("children", String(search.children));
    if (needsCaptcha) {
      if (!captcha) {
        setError("Please complete the security check.");
        return;
      }
      data.set("cf-turnstile-response", captcha);
    }
    setBusy(true);
    try {
      const res = await fetch(apiUrl("/api/bookings"), { method: "POST", body: data });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "We couldn't save your booking.");
      onDone(body as Confirmation);
    } catch (err) {
      setError((err as Error).message);
      // Tokens are single-use: get a fresh one for the retry.
      setCaptcha(null);
      setCaptchaReset((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-6 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
      <h3 className="text-lg font-bold">Your details · {roomType.name}</h3>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="guest_name">Full name</label>
          <input id="guest_name" name="guest_name" className="input" required minLength={2} maxLength={120} autoComplete="name" />
        </div>
        <div>
          <label className="label" htmlFor="guest_phone">Mobile number</label>
          <input id="guest_phone" name="guest_phone" className="input" required inputMode="tel" placeholder="09XX XXX XXXX" autoComplete="tel" />
        </div>
        <div>
          <label className="label" htmlFor="guest_email">Email</label>
          <input id="guest_email" name="guest_email" type="email" className="input" autoComplete="email" />
        </div>
        <div>
          <label className="label" htmlFor="guest_nationality">Nationality</label>
          <input id="guest_nationality" name="guest_nationality" className="input" defaultValue="Philippines" />
        </div>
        <div>
          <label className="label" htmlFor="sc_pwd_count">Senior Citizens / PWDs in the group</label>
          <select id="sc_pwd_count" name="sc_pwd_count" className="input" defaultValue="0">
            {Array.from({ length: search.adults + search.children + 1 }, (_, i) => (
              <option key={i} value={i}>{i}</option>
            ))}
          </select>
          <p className="mt-1 text-xs text-stone-500">Discount is applied at check-in once OSCA / PWD IDs are shown.</p>
        </div>
      </div>

      <div className="mt-5 rounded-xl bg-brand-50 p-4">
        <p className="font-semibold">
          Pay a {property.deposit_percent}% deposit of {formatPeso(deposit)} to confirm (total {formatPeso(total)})
        </p>
        <p className="mt-1 text-sm text-stone-700">
          {property.payment_instructions ?? "Pay through GCash, Maya or any QR Ph app, then upload the screenshot here."}
        </p>
        <label className="label mt-3" htmlFor="deposit_receipt">GCash / Maya / QR Ph screenshot</label>
        <input id="deposit_receipt" name="deposit_receipt" type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="block w-full text-sm" required />
      </div>

      {payload.turnstileSiteKey && <Turnstile siteKey={payload.turnstileSiteKey} onToken={setCaptcha} resetKey={captchaReset} />}
      {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <button className="btn-primary mt-5 w-full sm:w-auto" disabled={busy || (needsCaptcha && !captcha)}>{busy ? "Sending…" : "Send booking"}</button>
    </form>
  );
}
