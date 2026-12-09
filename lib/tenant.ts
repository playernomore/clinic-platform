/**
 * Tenant resolution from the request host. Pure functions with no Next.js
 * imports, so they run in proxy.ts and are easy to unit test.
 *
 *   demo-tier-a.yourapp.ph      -> { kind: "slug", value: "demo-tier-a" }
 *   demo-tier-a.localhost:3000  -> { kind: "slug", value: "demo-tier-a" }
 *   clinic.example.com          -> { kind: "domain", value: "clinic.example.com" }
 *   yourapp.ph, www.yourapp.ph, localhost:3000, *.vercel.app -> null (platform)
 */

export const DEMO_COOKIE = "demo_tenant";
export const DEMO_PARAM = "demo";
export const TENANT_HEADER = "x-clinic-slug";
/** Set by proxy.ts on the public sales page, where the Sales Demo Bar is hidden. */
export const MARKETING_HEADER = "x-velty-marketing";

/**
 * Sales demo hosts, e.g. demo.care.veltysolutions.com. They only ever serve the
 * fictional demo tenants below, and proxy.ts refuses to serve them at all when
 * the deployment is connected to Supabase (real clinic data). Add more hosts
 * with DEMO_HOSTS (comma separated).
 */
export const DEMO_HOSTS = ["demo.care.veltysolutions.com", "demo.localhost"];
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

/** Prefers x-forwarded-host (Vercel / Cloudflare), then host. */
export function getRequestHost(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  return (forwarded || headers.get("host") || "").toLowerCase();
}

export function resolveTenantFromHost(rawHost: string): TenantKey | null {
  const host = stripPort(rawHost.toLowerCase());
  if (!host) return null;

  const root = getRootDomain();
  const platformHosts = new Set([root, `www.${root}`, "localhost", "127.0.0.1"]);
  if (platformHosts.has(host) || host.endsWith(".vercel.app")) return null;

  for (const base of [root, "localhost"]) {
    if (host.endsWith(`.${base}`)) {
      const sub = host.slice(0, -(base.length + 1));
      if (sub === "www" || sub.includes(".") || !isValidSlug(sub)) return null;
      return { kind: "slug", value: sub };
    }
  }

  return { kind: "domain", value: host };
}
