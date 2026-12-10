/**
 * Subdomain tenancy: <slug>.veltysolutions.com -> the property with that slug.
 * On localhost and *.pages.dev previews, `?property=<slug>` picks one instead.
 */

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Subdomains VELTY Solutions keeps for itself (mirrors clinic-platform's lib/tenant.ts). */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "www", "app", "admin", "api", "auth", "login", "signup", "status", "help", "support", "docs", "blog",
  "mail", "email", "webmail", "smtp", "imap", "pop", "mx", "send", "cdn", "static", "assets", "files",
  "img", "images", "dev", "staging", "test", "preview", "beta", "demo", "care", "studio", "studios",
  "inventory", "hotel", "hotels", "billing", "pay", "payments", "portal", "dashboard", "account",
  "controlpanel", "control", "panel", "cp",
]);

function stripPort(host: string): string {
  return host.replace(/:\d+$/, "");
}

export function isValidSlug(value: string): boolean {
  return SLUG_PATTERN.test(value) && !RESERVED_SLUGS.has(value) && !value.startsWith("velty");
}

export function slugFromHost(rawHost: string, rootDomain: string): string | null {
  const host = stripPort(rawHost.trim().toLowerCase());
  const root = stripPort(rootDomain.trim().toLowerCase());
  if (!host.endsWith(`.${root}`)) return null;
  const sub = host.slice(0, -(root.length + 1));
  if (sub.includes(".")) return null;
  return isValidSlug(sub) ? sub : null;
}

function isDevHost(host: string): boolean {
  const h = stripPort(host.toLowerCase());
  return h === "localhost" || h === "127.0.0.1" || h.endsWith(".pages.dev");
}

/** The property slug a request is for, or null for the bare platform host. */
export function resolvePropertySlug(request: Request, rootDomain = "veltysolutions.com"): string | null {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  const fromHost = slugFromHost(host, rootDomain) ?? slugFromHost(host, "localhost");
  if (fromHost) return fromHost;
  const param = url.searchParams.get("property")?.toLowerCase() ?? "";
  return isDevHost(host) && isValidSlug(param) ? param : null;
}
