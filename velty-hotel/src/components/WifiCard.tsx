import { useCallback, useEffect, useState } from "react";

import { rpcMessage, type Booking } from "../lib/api";
import { formatValidUntil, guestWifiLink, printWifiSlip, qrSvg, type WifiLogin } from "../lib/wifi";
import type { StaffContext } from "./StaffGate";

const SET_BY: Record<string, string> = { system: "made at check-in", guest: "set by the guest", staff: "set by the desk" };

/** Guest WiFi for a checked-in stay: the login, the guest's link, print, and a fresh login. */
export function WifiCard({ ctx, booking, roomNumber }: { ctx: StaffContext; booking: Booking; roomNumber: string }) {
  const { supabase, property } = ctx;
  const [login, setLogin] = useState<WifiLogin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const fetchLogin = useCallback(async (): Promise<{ login: WifiLogin | null; error: string | null }> => {
    const { data, error } = await supabase.rpc("get_wifi_login", { p_booking_id: booking.id });
    if (error) return { login: null, error: rpcMessage(error) };
    return { login: ((Array.isArray(data) ? data[0] : data) as WifiLogin | undefined) ?? null, error: null };
  }, [supabase, booking.id]);
  const apply = useCallback((r: { login: WifiLogin | null; error: string | null }) => {
    setLogin(r.login);
    if (r.error) setError(r.error);
  }, []);
  const load = useCallback(async () => apply(await fetchLogin()), [fetchLogin, apply]);

  // Reload when the stay changes (check-in issues the login in the database).
  useEffect(() => {
    fetchLogin().then(apply);
  }, [fetchLogin, apply, booking.status]);

  async function reissue() {
    if (login?.username && !window.confirm("Make a new password and guest link? The old password and link stop working within a minute.")) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("reissue_wifi_login", { p_booking_id: booking.id });
    setBusy(false);
    if (error) setError(error.message === "wifi_disabled" ? "Guest WiFi is off. Turn it on in Rooms & rates." : rpcMessage(error));
    await load();
  }

  if (!login) return null;
  if (!login.enabled) {
    return <p className="rounded-lg bg-stone-50 p-3 text-xs text-stone-500">Guest WiFi is off. Owners can turn it on in Rooms &amp; rates.</p>;
  }

  const link = login.guest_token ? guestWifiLink(ctx.property.slug, login.guest_token) : null;
  return (
    <div className="space-y-2 rounded-lg ring-1 ring-stone-200 p-3">
      <p className="text-sm font-semibold">Guest WiFi{login.network_name ? ` · ${login.network_name}` : ""}</p>
      {error && <p className="rounded bg-red-50 p-2 text-xs text-red-800">{error}</p>}
      {login.username && login.password ? (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-stone-500">Username</dt><dd className="font-mono font-bold">{login.username}</dd>
            <dt className="text-stone-500">Password</dt><dd className="font-mono font-bold">{login.password}</dd>
          </dl>
          <p className="text-xs text-stone-500">
            {login.password_set_by ? SET_BY[login.password_set_by] : ""} · works until {formatValidUntil(login.valid_until)}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-secondary" disabled={!link} onClick={async () => {
              if (!link) return;
              await navigator.clipboard.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}>{copied ? "Link copied" : "Copy guest link"}</button>
            <button className="btn-secondary" onClick={() => printWifiSlip({
              propertyName: property.name,
              guestName: booking.guest_name ?? "",
              roomNumber,
              networkName: login.network_name,
              username: login.username!,
              password: login.password!,
              validUntil: login.valid_until,
              link: link ?? "",
            }) || setError("Allow pop-ups to print the WiFi slip.")}>Print slip</button>
          </div>
          {link && (
            <button className="btn-secondary w-full" onClick={() => setShowQr((v) => !v)}>{showQr ? "Hide QR code" : "Show QR code for the guest to scan"}</button>
          )}
          {showQr && link && (
            // SVG built locally by qrcode-generator from our own link; no user HTML.
            <div className="mx-auto w-48" dangerouslySetInnerHTML={{ __html: qrSvg(link) }} />
          )}
          <p className="text-xs text-stone-500">The guest scans the QR, or you send the link by SMS / Viber: they see the login and can change the password themselves.</p>
          <button className="btn-secondary w-full" disabled={busy} onClick={reissue}>New password &amp; link</button>
        </>
      ) : (
        <button className="btn-primary w-full" disabled={busy} onClick={reissue}>Create WiFi login</button>
      )}
    </div>
  );
}
