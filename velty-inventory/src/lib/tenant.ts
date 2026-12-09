/**
 * Store resolution from the browser host, like clinic-platform's lib/tenant.ts:
 *   botika-a.veltysolutions.com -> "botika-a"
 *   botika-a.localhost:5173     -> "botika-a"
 *   anything else (pages.dev previews, localhost) -> ?store=<slug>, remembered.
 */
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const RESERVED = new Set(["www", "app", "api", "admin"]);
const STORAGE_KEY = "velty-store-slug";

export function isValidSlug(v: string | null | undefined): v is string {
  return !!v && SLUG.test(v) && !RESERVED.has(v);
}

export function slugFromHost(host: string, rootDomain: string): string | null {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  for (const base of [rootDomain.toLowerCase(), "localhost"]) {
    if (h.endsWith(`.${base}`)) {
      const sub = h.slice(0, -(base.length + 1));
      return !sub.includes(".") && isValidSlug(sub) ? sub : null;
    }
  }
  return null;
}

export function resolveStoreSlug(): string | null {
  const root = import.meta.env.VITE_ROOT_DOMAIN || "veltysolutions.com";
  const fromHost = slugFromHost(window.location.host, root);
  if (fromHost) return fromHost;
  const param = new URLSearchParams(window.location.search).get("store")?.toLowerCase();
  if (isValidSlug(param)) {
    localStorage.setItem(STORAGE_KEY, param);
    return param;
  }
  const saved = localStorage.getItem(STORAGE_KEY);
  return isValidSlug(saved) ? saved : null;
}
