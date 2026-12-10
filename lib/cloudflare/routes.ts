import "server-only";

import { getRootDomain } from "@/lib/tenant";

/**
 * Cloudflare Worker routes for clinic web addresses (<slug>.veltysolutions.com).
 *
 * The zone's wildcard DNS record and free Universal SSL certificate already cover every
 * <name>.veltysolutions.com, but VELTYStudio uses the same zone for its studios, so each clinic gets
 * its own route to this Worker instead of a catch-all route.
 *
 * Env (server only, production Worker):
 *   CLOUDFLARE_ROUTES_TOKEN   API token: "Zone > Zone > Read" + "Zone > Workers Routes > Edit", this zone only
 *   CLOUDFLARE_ROUTE_WORKER   Worker the routes point to (default: veltycare-production)
 * The zone is looked up by NEXT_PUBLIC_ROOT_DOMAIN.
 */

const API = "https://api.cloudflare.com/client/v4";
const DEFAULT_WORKER = "veltycare-production";

export type RouteResult =
  | { status: "created" | "exists"; pattern: string }
  | { status: "not_configured" }
  | { status: "taken"; pattern: string; worker: string }
  | { status: "error"; message: string };

type CfRoute = { id: string; pattern: string; script?: string | null };
type CfResponse<T> = { success: boolean; result: T; errors?: { message: string }[] };

function config(): { token: string; worker: string; root: string } | null {
  const token = process.env.CLOUDFLARE_ROUTES_TOKEN?.trim();
  const root = getRootDomain();
  if (!token || !root || root === "localhost" || !root.includes(".")) return null;
  return { token, worker: process.env.CLOUDFLARE_ROUTE_WORKER?.trim() || DEFAULT_WORKER, root };
}

export function clinicRoutePattern(slug: string, root = getRootDomain()): string {
  return `${slug}.${root}/*`;
}

async function cf<T>(token: string, path: string, init?: RequestInit): Promise<CfResponse<T>> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...init?.headers },
    cache: "no-store",
  });
  const body = (await response.json().catch(() => null)) as CfResponse<T> | null;
  if (!body) return { success: false, result: undefined as T, errors: [{ message: `HTTP ${response.status}` }] };
  return body;
}

let zoneCache: { root: string; id: string } | null = null;

async function zoneId(token: string, root: string): Promise<string | null> {
  if (zoneCache?.root === root) return zoneCache.id;
  // The zone is the last two labels of the root domain (veltysolutions.com).
  const zoneName = root.split(".").slice(-2).join(".");
  const res = await cf<{ id: string }[]>(token, `/zones?name=${encodeURIComponent(zoneName)}`);
  const id = res.success ? res.result?.[0]?.id : undefined;
  if (!id) return null;
  zoneCache = { root, id };
  return id;
}

async function findRoute(token: string, zone: string, pattern: string): Promise<CfRoute | null | "error"> {
  const res = await cf<CfRoute[]>(token, `/zones/${zone}/workers/routes`);
  if (!res.success) return "error";
  return res.result.find((route) => route.pattern === pattern) ?? null;
}

/** Whether <slug>.<root> is free on Cloudflare: no route, or one that already points to this Worker. */
export async function checkClinicRoute(slug: string): Promise<RouteResult> {
  const cfg = config();
  if (!cfg) return { status: "not_configured" };
  try {
    const zone = await zoneId(cfg.token, cfg.root);
    if (!zone) return { status: "error", message: "Cloudflare zone not found for this token." };
    const pattern = clinicRoutePattern(slug, cfg.root);
    const route = await findRoute(cfg.token, zone, pattern);
    if (route === "error") return { status: "error", message: "Could not read Cloudflare routes." };
    if (!route) return { status: "created", pattern }; // free; nothing created yet
    if (route.script && route.script !== cfg.worker) return { status: "taken", pattern, worker: route.script };
    return { status: "exists", pattern };
  } catch {
    return { status: "error", message: "Could not reach Cloudflare." };
  }
}

/** Adds the route <slug>.<root>/* -> this Worker. Safe to call again. */
export async function ensureClinicRoute(slug: string): Promise<RouteResult> {
  const cfg = config();
  if (!cfg) return { status: "not_configured" };
  try {
    const zone = await zoneId(cfg.token, cfg.root);
    if (!zone) return { status: "error", message: "Cloudflare zone not found for this token." };
    const pattern = clinicRoutePattern(slug, cfg.root);
    const route = await findRoute(cfg.token, zone, pattern);
    if (route === "error") return { status: "error", message: "Could not read Cloudflare routes." };
    if (route) {
      if (route.script && route.script !== cfg.worker) return { status: "taken", pattern, worker: route.script };
      return { status: "exists", pattern };
    }
    const res = await cf<CfRoute>(cfg.token, `/zones/${zone}/workers/routes`, {
      method: "POST",
      body: JSON.stringify({ pattern, script: cfg.worker }),
    });
    if (!res.success) return { status: "error", message: res.errors?.[0]?.message ?? "Cloudflare refused the route." };
    return { status: "created", pattern };
  } catch {
    return { status: "error", message: "Could not reach Cloudflare." };
  }
}

/** True when the address is used by something other than this Worker (e.g. a VELTYStudio studio). */
export async function isClinicAddressTaken(slug: string): Promise<boolean> {
  return (await checkClinicRoute(slug)).status === "taken";
}
