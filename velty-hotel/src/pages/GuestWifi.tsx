import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import { apiUrl, type PropertyPayload } from "../lib/api";
import { formatValidUntil } from "../lib/wifi";

type GuestWifiView = {
  propertyName: string;
  networkName: string | null;
  roomNumber: string | null;
  guestName: string | null;
  username: string;
  password: string;
  validUntil: string;
  guestCanChange: boolean;
  devices: number;
};

const PASSWORD_RULE = /^[A-Za-z0-9!@#$%*._-]{8,32}$/;

/** `/wifi?t=…`: the guest's own WiFi login for this stay, with password control. */
export function GuestWifi({ payload }: { payload: PropertyPayload }) {
  const token = new URLSearchParams(window.location.search).get("t") ?? "";
  const [view, setView] = useState<GuestWifiView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    let active = true;
    fetch(apiUrl(`/api/wifi?t=${encodeURIComponent(token)}`))
      .then(async (res) => {
        const body = await res.json();
        if (!active) return;
        if (res.ok) setView(body as GuestWifiView);
        else setError(body.error ?? "This WiFi link has expired. Please ask the front desk.");
      })
      .catch(() => active && setError("Couldn't load your WiFi details. Check your connection and try again."));
    return () => {
      active = false;
    };
  }, [token]);

  async function change(body: { password?: string; regenerate?: boolean }, done: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(apiUrl("/api/wifi"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ t: token, ...body }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't change the password.");
      setView(data as GuestWifiView);
      setShow(true);
      setDraft("");
      setNotice(done);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!PASSWORD_RULE.test(draft)) {
      setError("Use 8 to 32 letters, numbers or ! @ # $ % * . _ -");
      return;
    }
    void change({ password: draft }, "Password changed. Sign in again on your devices in about a minute.");
  }

  return (
    <div className="mx-auto min-h-screen max-w-md space-y-4 p-4 pb-16">
      <header className="pt-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{view?.propertyName ?? payload.property.name}</p>
        <h1 className="text-2xl font-bold">Your WiFi</h1>
        {view && <p className="text-sm text-stone-600">{view.guestName} · Room {view.roomNumber}</p>}
      </header>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{notice}</p>}
      {!view && !error && <p className="text-stone-500">Loading…</p>}

      {view && (
        <>
          <section className="space-y-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
            {view.networkName && <Line label="Network" value={view.networkName} />}
            <Line label="Username" value={view.username} mono />
            <Line label="Password" value={show ? view.password : "••••••••"} copyValue={view.password} mono
              extra={<button className="text-sm font-semibold text-brand-700" onClick={() => setShow((s) => !s)}>{show ? "Hide" : "Show"}</button>} />
            <p className="text-xs text-stone-500">
              Works until {formatValidUntil(view.validUntil)} · up to {view.devices} device{view.devices === 1 ? "" : "s"} at a time
            </p>
          </section>

          <section className="space-y-1 rounded-xl bg-stone-50 p-4 text-sm text-stone-700">
            <p className="font-semibold">How to connect</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Join {view.networkName ? <b>{view.networkName}</b> : "the guest network"} in your phone&apos;s WiFi settings.</li>
              <li>A sign-in page opens. Enter the username and password above.</li>
              <li>No page? Open any website, such as example.com.</li>
            </ol>
          </section>

          {view.guestCanChange ? (
            <section className="space-y-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
              <p className="font-semibold">Change your password</p>
              <p className="text-xs text-stone-500">Devices using the old password are signed out within about a minute.</p>
              <form onSubmit={submit} className="space-y-2">
                <label className="label" htmlFor="wifi-new">New password</label>
                <input id="wifi-new" className="input font-mono" autoComplete="new-password" minLength={8} maxLength={32}
                  value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="8 or more characters" />
                <button className="btn-primary w-full" disabled={busy || draft.length < 8}>Save my password</button>
              </form>
              <button className="btn-secondary w-full" disabled={busy}
                onClick={() => change({ regenerate: true }, "New password made. Sign in again on your devices in about a minute.")}>
                Make a new random password
              </button>
            </section>
          ) : (
            <p className="text-sm text-stone-600">Need a new password? Please ask the front desk.</p>
          )}
        </>
      )}
    </div>
  );
}

function Line({ label, value, copyValue, mono, extra }: { label: string; value: string; copyValue?: string; mono?: boolean; extra?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="label">{label}</p>
      <div className="flex items-center gap-3">
        <span className={`mr-auto break-all text-lg ${mono ? "font-mono font-bold tracking-wide" : "font-semibold"}`}>{value}</span>
        {extra}
        <button className="text-sm font-semibold text-brand-700" onClick={async () => {
          await navigator.clipboard.writeText(copyValue ?? value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}>{copied ? "Copied" : "Copy"}</button>
      </div>
    </div>
  );
}
