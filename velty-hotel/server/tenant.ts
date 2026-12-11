/**
 * Path tenancy on one host, hotel.veltysolutions.com:
 *   /                      landing page          /login        staff sign-in
 *   /frontdesk[/section]   staff workspace       /[slug]       0%-commission booking portal
 *   /[slug]/wifi           a guest's WiFi page
 * API calls name their property with `?property=<slug>` (or the
 * `x-velty-property` header); the browser adds it from the page's path, or
 * from the property a staff member picked at sign-in.
 *
 * Shared by the Pages Functions and the browser (src/ imports it), so it has
 * no runtime dependencies.
 */

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Words a property can't use as its slug: app routes plus names VELTY keeps. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  // App routes on hotel.veltysolutions.com.
  "for", "demo", "login", "logout", "signup", "frontdesk", "housekeeping", "setup", "chat", "files", "reports",
  "billing", "wifi", "pricing", "privacy", "terms", "api", "assets", "favicon", "robots", "sitemap",
  // Kept from the VELTY platform list (mirrors clinic-platform's lib/tenant.ts).
  "www", "app", "admin", "auth", "status", "help", "support", "docs", "blog",
  "mail", "email", "webmail", "smtp", "imap", "pop", "mx", "send", "cdn", "static", "img", "images",
  "dev", "staging", "test", "preview", "beta", "care", "studio", "studios", "inventory", "hotel", "hotels",
  "pay", "payments", "portal", "dashboard", "account", "controlpanel", "control", "panel", "cp",
]);

export function isValidSlug(value: string): boolean {
  return SLUG_PATTERN.test(value) && !RESERVED_SLUGS.has(value) && !value.startsWith("velty");
}

/** The property slug an API request names, or null. */
export function resolvePropertySlug(request: Request): string | null {
  const fromHeader = request.headers.get("x-velty-property")?.trim().toLowerCase() ?? "";
  if (isValidSlug(fromHeader)) return fromHeader;
  const fromQuery = new URL(request.url).searchParams.get("property")?.trim().toLowerCase() ?? "";
  return isValidSlug(fromQuery) ? fromQuery : null;
}

export const STAFF_SECTIONS = ["frontdesk", "housekeeping", "setup", "chat", "files", "reports", "billing"] as const;
export type StaffSection = (typeof STAFF_SECTIONS)[number];

export type Route =
  | { kind: "landing" }
  | { kind: "login" }
  | { kind: "staff"; section: StaffSection }
  | { kind: "portal"; slug: string }
  | { kind: "wifi"; slug: string }
  | { kind: "not_found" };

/** Which screen a browser path shows. */
export function parseRoute(pathname: string): Route {
  const parts = pathname.split("/").filter(Boolean).map((p) => decodeURIComponent(p).toLowerCase());
  if (parts.length === 0) return { kind: "landing" };
  if (parts[0] === "login" && parts.length === 1) return { kind: "login" };
  if (parts[0] === "frontdesk") {
    if (parts.length === 1) return { kind: "staff", section: "frontdesk" };
    const section = parts[1] as StaffSection;
    return parts.length === 2 && section !== "frontdesk" && STAFF_SECTIONS.includes(section)
      ? { kind: "staff", section }
      : { kind: "not_found" };
  }
  if (isValidSlug(parts[0])) {
    if (parts.length === 1) return { kind: "portal", slug: parts[0] };
    if (parts.length === 2 && parts[1] === "wifi") return { kind: "wifi", slug: parts[0] };
  }
  return { kind: "not_found" };
}

/** Browser path for a staff section. */
export function staffPath(section: StaffSection): string {
  return section === "frontdesk" ? "/frontdesk" : `/frontdesk/${section}`;
}
