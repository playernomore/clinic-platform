import { useCallback, useEffect, useState, type FormEvent } from "react";

import { rpcMessage } from "../lib/api";
import type { StaffContext } from "./StaffGate";

type Settings = {
  enabled: boolean;
  network_name: string | null;
  guest_can_change: boolean;
  devices_per_room: number;
  grace_hours: number;
};
type RouterStatus = { has_key: boolean; key_created_at: string | null; last_seen_at: string | null };

const DEFAULTS: Settings = { enabled: false, network_name: "", guest_can_change: true, devices_per_room: 3, grace_hours: 2 };

const when = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "never";

/** Owners / managers: switch guest WiFi on, name the network, and connect the router. */
export function WifiSettings({ supabase, property }: Pick<StaffContext, "supabase" | "property">) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [router, setRouter] = useState<RouterStatus | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const fetchAll = useCallback(async () => {
    const [s, r] = await Promise.all([
      supabase.from("wifi_settings").select("enabled, network_name, guest_can_change, devices_per_room, grace_hours")
        .eq("property_id", property.id).maybeSingle(),
      supabase.rpc("wifi_router_status", { p_property_id: property.id }),
    ]);
    return {
      settings: (s.data as Settings | null) ?? DEFAULTS,
      router: ((Array.isArray(r.data) ? r.data[0] : r.data) as RouterStatus | undefined) ?? null,
    };
  }, [supabase, property.id]);
  const apply = useCallback((r: { settings: Settings; router: RouterStatus | null }) => {
    setSettings(r.settings);
    setRouter(r.router);
  }, []);
  const load = useCallback(async () => apply(await fetchAll()), [fetchAll, apply]);

  useEffect(() => {
    fetchAll().then(apply);
  }, [fetchAll, apply]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const patch = {
      property_id: property.id,
      enabled: f.get("enabled") === "on",
      network_name: String(f.get("network_name") ?? "").trim() || null,
      guest_can_change: f.get("guest_can_change") === "on",
      devices_per_room: Number(f.get("devices_per_room")),
      grace_hours: Number(f.get("grace_hours")),
      updated_at: new Date().toISOString(),
    };
    setBusy(true);
    const { error } = await supabase.from("wifi_settings").upsert(patch);
    setBusy(false);
    setMessage(error ? { ok: false, text: error.code === "23514" ? "Network name up to 32 characters, 1–10 devices, 0–24 grace hours." : rpcMessage(error) }
      : { ok: true, text: patch.enabled ? "Guest WiFi is on. Each check-in now gets its own login." : "Guest WiFi saved (off)." });
    await load();
  }

  async function rotateKey() {
    if (router?.has_key && !window.confirm("Make a new router key? The router stops syncing until you paste the new key into it.")) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("rotate_wifi_router_key", { p_property_id: property.id });
    setBusy(false);
    if (error) setMessage({ ok: false, text: rpcMessage(error) });
    else setNewKey(data as string);
    await load();
  }

  if (!settings) return null;
  const feed = `${window.location.origin}/api/wifi/router-feed?property=${encodeURIComponent(property.slug)}`;
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">Guest WiFi</h2>
      <p className="text-sm text-stone-600">
        Each stay gets its own login at Check-In: the username is the guest&apos;s surname, with a fresh password. Guests see it, and can change it,
        from a private link; it stops working at Check-Out.
      </p>
      {message && <p className={`rounded-lg p-3 text-sm ${message.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-800"}`}>{message.text}</p>}
      <form onSubmit={save} className="grid gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200 sm:grid-cols-4">
        <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-4">
          <input type="checkbox" name="enabled" defaultChecked={settings.enabled} /> Give every checked-in guest a WiFi login
        </label>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="wifi-ssid">Network name (SSID)</label>
          <input id="wifi-ssid" name="network_name" className="input" maxLength={32} defaultValue={settings.network_name ?? ""} placeholder="CasaAlon-Guest" />
        </div>
        <div>
          <label className="label" htmlFor="wifi-dev">Devices per room</label>
          <input id="wifi-dev" name="devices_per_room" type="number" min={1} max={10} className="input" defaultValue={settings.devices_per_room} />
        </div>
        <div>
          <label className="label" htmlFor="wifi-grace">Hours after check-out time</label>
          <input id="wifi-grace" name="grace_hours" type="number" min={0} max={24} className="input" defaultValue={settings.grace_hours} />
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-3">
          <input type="checkbox" name="guest_can_change" defaultChecked={settings.guest_can_change} /> Guests can change their own password
        </label>
        <button className="btn-primary" disabled={busy}>Save WiFi</button>
      </form>

      <div className="space-y-2 rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200 text-sm">
        <p className="font-semibold">Router</p>
        <p className="text-stone-600">
          The router (MikroTik hotspot, or an Omada / UniFi / RADIUS adapter) pulls the list of live logins every minute, so no port needs opening.
          {router?.has_key ? ` Last sync: ${when(router.last_seen_at)}.` : " No router connected yet."}
        </p>
        {newKey && (
          <div className="space-y-2 rounded-lg bg-amber-50 p-3">
            <p className="font-semibold text-amber-900">Router key (shown once, copy it now)</p>
            <code className="block break-all rounded bg-white p-2 text-xs">{newKey}</code>
            <p className="text-xs text-amber-900">MikroTik (RouterOS 7), in a terminal on the router:</p>
            <pre className="overflow-x-auto rounded bg-white p-2 text-[11px] leading-snug">{`/system script add name=velty-wifi source={
  /tool fetch url="${feed}&format=mikrotik" http-header-field="Authorization: Bearer ${newKey}" dst-path=velty-wifi.rsc
  /import velty-wifi.rsc
}
/system scheduler add name=velty-wifi interval=1m on-event=velty-wifi`}</pre>
            <p className="text-xs text-amber-900">Other controllers: GET <code>{feed}</code> with the same header returns JSON.</p>
          </div>
        )}
        <button className="btn-secondary" disabled={busy} onClick={rotateKey}>{router?.has_key ? "New router key" : "Connect a router"}</button>
      </div>
    </section>
  );
}
