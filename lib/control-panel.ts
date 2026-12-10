/**
 * The VELTY control panel (/admin) has its own address in production,
 * controlpanel.veltysolutions.com, so clinics never see it on the clinic app's
 * address. Pure helpers with no Next.js imports, so proxy.ts can use them.
 *
 * Local development and demo deployments keep /admin on every host.
 */

export const CONTROL_PANEL_URL = (
  process.env.NEXT_PUBLIC_CONTROL_PANEL_URL ?? "https://controlpanel.veltysolutions.com"
).replace(/\/+$/, "");

/** Hosts that serve only the control panel. */
export const CONTROL_PANEL_HOSTS = ["controlpanel.veltysolutions.com", "controlpanel.localhost"];

export function isControlPanelHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/:\d+$/, "");
  let configured: string | null = null;
  try {
    configured = new URL(CONTROL_PANEL_URL).hostname.toLowerCase();
  } catch {
    configured = null;
  }
  return CONTROL_PANEL_HOSTS.includes(host) || host === configured;
}

/** True on the real production deployment: /admin lives only on the control panel address. */
export function isControlPanelSeparated(): boolean {
  return process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_DEMO_MODE !== "true";
}

/** Link from the clinic app into the control panel, e.g. "/admin". */
export function controlPanelHref(path: string): string {
  return isControlPanelSeparated() ? `${CONTROL_PANEL_URL}${path}` : path;
}

/** Link from the control panel back to the clinic app, e.g. "/login". */
export function clinicAppHref(path: string): string {
  const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
  return isControlPanelSeparated() && site ? `${site}${path}` : path;
}

/** Paths the control panel address serves; anything else there goes to /admin. */
export function isControlPanelPath(pathname: string): boolean {
  return ["/admin", "/auth", "/api"].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** Control panel paths that must never answer on the clinic app's address. */
export function isAdminOnlyPath(pathname: string): boolean {
  return ["/admin", "/api/admin"].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
