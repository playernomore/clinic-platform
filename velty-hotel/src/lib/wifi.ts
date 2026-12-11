/** Guest WiFi helpers for the front desk and the guest page. */
import qrcode from "qrcode-generator";

export type WifiLogin = {
  username: string | null;
  password: string | null;
  guest_token: string | null;
  network_name: string | null;
  room_number: string | null;
  valid_until: string | null;
  password_set_by: "system" | "guest" | "staff" | null;
  password_changed_at: string | null;
  enabled: boolean;
};

/** The guest's private page for this stay; keeps `?property=` on dev hosts. */
export function guestWifiLink(token: string): string {
  const url = new URL("/wifi", window.location.origin);
  url.searchParams.set("t", token);
  const property = new URLSearchParams(window.location.search).get("property");
  if (property) url.searchParams.set("property", property);
  return url.toString();
}

export function formatValidUntil(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}

/** An SVG QR code (scales to its box) for a link or a WiFi join string. */
export function qrSvg(text: string): string {
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

/**
 * Phone-camera "join network" code for the open guest SSID (the captive
 * portal asks for the username and password after joining).
 */
export function wifiJoinString(ssid: string): string {
  return `WIFI:T:nopass;S:${ssid.replace(/([\\;,:"])/g, "\\$1")};;`;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Opens a small printable WiFi slip (for the key card sleeve) and prints it. */
export function printWifiSlip(slip: {
  propertyName: string;
  guestName: string;
  roomNumber: string;
  networkName: string | null;
  username: string;
  password: string;
  validUntil: string | null;
  link: string;
}) {
  const w = window.open("", "_blank", "width=420,height=560");
  if (!w) return false;
  const row = (label: string, value: string, mono = false) =>
    `<tr><th>${escapeHtml(label)}</th><td${mono ? ' class="mono"' : ""}>${escapeHtml(value)}</td></tr>`;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>WiFi · Room ${escapeHtml(slip.roomNumber)}</title>
<style>
  body{font-family:system-ui,sans-serif;margin:24px;color:#1c1917}
  h1{font-size:18px;margin:0}p{margin:4px 0 16px;color:#57534e;font-size:13px}
  table{border-collapse:collapse;width:100%;font-size:15px}th{text-align:left;color:#78716c;font-weight:600;padding:6px 8px 6px 0;width:40%}
  td{padding:6px 0}.mono{font-family:ui-monospace,Menlo,monospace;font-size:20px;font-weight:700;letter-spacing:.04em}
  .small{font-size:11px;color:#78716c;margin-top:16px}.link{word-break:break-all}
  .qrs{display:flex;gap:16px;margin-top:16px}.qr{flex:1;text-align:center;font-size:12px;color:#57534e}.qr svg{width:100%;max-width:150px;height:auto}
</style></head><body>
<h1>${escapeHtml(slip.propertyName)} · Guest WiFi</h1>
<p>${escapeHtml(slip.guestName)} · Room ${escapeHtml(slip.roomNumber)}</p>
<table>
${slip.networkName ? row("Network", slip.networkName) : ""}
${row("Username", slip.username, true)}
${row("Password", slip.password, true)}
${slip.validUntil ? row("Works until", formatValidUntil(slip.validUntil)) : ""}
</table>
<div class="qrs">
${slip.networkName ? `<div class="qr">${qrSvg(wifiJoinString(slip.networkName))}<br>1. Scan to join WiFi</div>` : ""}
${slip.link ? `<div class="qr">${qrSvg(slip.link)}<br>${slip.networkName ? "2. " : ""}Scan for your login</div>` : ""}
</div>
<p class="small">Join the network, then sign in on the page that opens. To see or change your password on your phone, scan the code or open:<br><span class="link">${escapeHtml(slip.link)}</span></p>
<script>window.onload=function(){window.print()}</script>
</body></html>`);
  w.document.close();
  return true;
}
