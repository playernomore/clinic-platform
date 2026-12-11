/**
 * Tenant resolution from the request host. Pure functions with no Next.js
 * imports, so they run in proxy.ts and are easy to unit test.
 *
 *   demo-tier-a.yourapp.ph      -> { kind: "slug", value: "demo-tier-a" }
 *   demo-tier-a.localhost:3000  -> { kind: "slug", value: "demo-tier-a" }
 *   clinic.example.com          -> { kind: "domain", value: "clinic.example.com" }
 *   yourapp.ph, www.yourapp.ph, localhost:3000-> null (platform)
 */

export const DEMO_COOKIE = "demo_tenant";
export const DEMO_PARAM = "demo";
export const TENANT_HEADER = "x-clinic-slug";
/** Set by proxy.ts on the public sales page, where the Sales Demo Bar is hidden. */
export const MARKETING_HEADER = "x-velty-marketing";

/**
 * Sales demo hosts, e.g. demo.clinic.veltysolutions.com. They only ever serve the
 * fictional demo tenants below, and proxy.ts refuses to serve them at all when
 * the deployment is connected to Supabase (real clinic data). Add more hosts
 * with DEMO_HOSTS (comma separated).
 */
export const DEMO_HOSTS = [
  "demo.clinic.veltysolutions.com",
  "demo.care.veltysolutions.com",
  "demo.localhost",
];
/** The fictional tenants from lib/demo-tenants.ts / seed.sql. */
export const DEMO_SLUGS = ["demo-tier-a", "demo-tier-b", "demo-tier-c"] as const;
/** Where a demo host lands: Package C, every add-on switched on. */
export const DEMO_HOST_DEFAULT_SLUG = "demo-tier-c";

export function isDemoHost(rawHost: string): boolean {
  const host = stripPort(rawHost.toLowerCase());
  const extra = (process.env.DEMO_HOSTS ?? "")
    .split(",")
    .map((h) => stripPort(h.trim().toLowerCase()))
    .filter(Boolean);
  return [...DEMO_HOSTS, ...extra].includes(host);
}

/**
 * Names a clinic can't take as its web address. Clinic sites live at <slug>.NEXT_PUBLIC_ROOT_DOMAIN
 * (production: veltysolutions.com), which VELTY Solutions also uses for its own products and mail,
 * e.g. care.veltysolutions.com, controlpanel..., demo.care..., studios..., send... (Resend).
 */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "www", "app", "admin", "api", "auth", "login", "signup", "sites", "status", "help", "support", "docs", "blog",
  "mail", "email", "webmail", "smtp", "imap", "pop", "mx", "send", "rsend", "bounce", "ns1", "ns2", "cdn", "static",
  "assets", "files", "img", "images", "dev", "staging", "test", "preview", "beta", "demo", "care", "clinic", "studio", "studios",
  "inventory", "ims", "erp", "velty", "veltycare", "veltystudio", "veltysolutions", "billing", "pay", "payments",
  "portal", "dashboard", "account", "accounts", "shop", "store", "controlpanel", "control", "panel", "cp",
]);

export function isReservedSlug(value: string): boolean {
  return RESERVED_SLUGS.has(value) || value.startsWith("velty");
}

/** The app's own host (from NEXT_PUBLIC_SITE_URL), e.g. care.veltysolutions.com. */
export function getPlatformHost(): string | null {
  try {
    const url = process.env.NEXT_PUBLIC_SITE_URL;
    return url ? new URL(url).host.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Old app addresses that now redirect to the app's own host (NEXT_PUBLIC_SITE_URL). */
export const LEGACY_APP_HOSTS = ["veltycare.veltysolutions.com"];

/**
 * Where a request on an old app address should go, or null to serve it here.
 * Only redirects once NEXT_PUBLIC_SITE_URL points somewhere else, so the old
 * address keeps working until the new one is set up. /api stays put: webhooks
 * (PayMongo) and cron calls must not be redirected.
 */
export function legacyHostRedirect(rawHost: string, pathname: string): string | null {
  const host = stripPort(rawHost.toLowerCase());
  if (!LEGACY_APP_HOSTS.includes(host)) return null;
  if (pathname === "/api" || pathname.startsWith("/api/")) return null;
  const target = getPlatformHost();
  if (!target || stripPort(target) === host) return null;
  return target;
}

export function isDemoSlug(value: string | null | undefined): value is string {
  return !!value && (DEMO_SLUGS as readonly string[]).includes(value);
}

export type TenantKey = { kind: "slug"; value: string } | { kind: "domain"; value: string };

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function getRootDomain(): string {
  return stripPort((process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost").toLowerCase());
}

/** The `?demo=` switcher is on in development, or anywhere demo mode is enabled. */
export function isDemoModeEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_DEMO_MODE === "true"
  );
}

export function isValidSlug(value: string | null | undefined): value is string {
  return !!value && SLUG_PATTERN.test(value);
}

function stripPort(host: string): string {
  return host.replace(/:\d+$/, "");
}

/** Prefers x-forwarded-host (proxies), then host. */
export function getRequestHost(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  return (forwarded || headers.get("host") || "").toLowerCase();
}

export function resolveTenantFromHost(rawHost: string): TenantKey | null {
  const host = stripPort(rawHost.toLowerCase());
  if (!host) return null;

  const root = getRootDomain();
  const platformHosts = new Set([root, `www.${root}`, "localhost", "127.0.0.1"]);
  const platformHost = getPlatformHost();
  if (platformHost) platformHosts.add(stripPort(platformHost));
  if (platformHosts.has(host)) return null;

  for (const base of [root, "localhost"]) {
    if (host.endsWith(`.${base}`)) {
      const sub = host.slice(0, -(base.length + 1));
      if (sub.includes(".") || !isValidSlug(sub) || isReservedSlug(sub)) return null;
      return { kind: "slug", value: sub };
    }
  }

  return { kind: "domain", value: host };
}
