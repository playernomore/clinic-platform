import "server-only";

import type { PlatformAdmin } from "@/lib/admin/auth";
import { INVENTORY_ENABLED } from "@/lib/admin/products";
import { createAdminClient } from "@/lib/supabase/admin";
import { inventorySource, listStores } from "@/lib/inventory/data";
import { isStudioConnected, listControlStudios } from "@/lib/products/studio";

/**
 * Live checks for the control panel's Health page, run when the page loads
 * (no stored history yet). Each check has an 8-second limit and never throws.
 */

export type HealthState = "ok" | "warn" | "down" | "off";

export type HealthCheck = {
  group: "Sites" | "Connections" | "Settings";
  name: string;
  detail: string;
  state: HealthState;
  ms?: number;
  href?: string;
};

const TIMEOUT_MS = 8000;

/** Public addresses watched on the Health page. */
export const WATCHED_SITES: { name: string; url: string }[] = [
  { name: "VELTYCare app", url: "https://veltycare.veltysolutions.com/login" },
  { name: "VELTYStudio app", url: "https://veltystudio.veltysolutions.com/login" },
  { name: "VELTYCare demo", url: "https://demo.care.veltysolutions.com/" },
  { name: "VELTYStudio demo", url: "https://demo.studio.veltysolutions.com/" },
  { name: "VELTY Solutions website", url: "https://veltysolutions.com/" },
];

async function checkSite(site: { name: string; url: string }): Promise<HealthCheck> {
  const started = Date.now();
  try {
    const res = await fetch(site.url, {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": "VELTY-control-panel-health/1" },
    });
    const ms = Date.now() - started;
    const state: HealthState = res.status >= 500 ? "down" : res.status >= 400 ? "warn" : ms > 3000 ? "warn" : "ok";
    return { group: "Sites", name: site.name, detail: `HTTP ${res.status}`, state, ms, href: site.url };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return {
      group: "Sites",
      name: site.name,
      detail: timedOut ? `No answer in ${TIMEOUT_MS / 1000} s` : "Could not connect",
      state: "down",
      href: site.url,
    };
  }
}

async function checkCareDatabase(admin: PlatformAdmin): Promise<HealthCheck> {
  const name = "VELTYCare database";
  if (admin.mode === "demo") return { group: "Connections", name, detail: "Demo mode: in-memory data", state: "off" };
  const started = Date.now();
  try {
    const { count, error } = await createAdminClient().from("clinics").select("id", { count: "exact", head: true });
    const ms = Date.now() - started;
    if (error) return { group: "Connections", name, detail: "Query failed", state: "down", ms };
    return { group: "Connections", name, detail: `${count ?? 0} clinics`, state: ms > 2000 ? "warn" : "ok", ms };
  } catch {
    return { group: "Connections", name, detail: "Supabase keys missing or unreachable", state: "down" };
  }
}

async function checkStudioApi(admin: PlatformAdmin): Promise<HealthCheck> {
  const name = "VELTYStudio platform API";
  if (!isStudioConnected()) {
    return { group: "Connections", name, detail: "Not connected: set VELTY_PLATFORM_SECRET on both Workers", state: "off" };
  }
  const started = Date.now();
  const result = await listControlStudios(admin);
  const ms = Date.now() - started;
  return result.ok
    ? { group: "Connections", name, detail: `${result.data.length} studios`, state: ms > 3000 ? "warn" : "ok", ms }
    : { group: "Connections", name, detail: result.message, state: "down", ms };
}

async function checkInventory(admin: PlatformAdmin): Promise<HealthCheck> {
  const name = "VELTY Inventory database";
  const source = inventorySource(admin);
  if (source === null) {
    return { group: "Connections", name, detail: "Not connected: set INVENTORY_SUPABASE_URL and its service key", state: "off" };
  }
  if (source === "demo") return { group: "Connections", name, detail: "Demo mode: sample stores", state: "off" };
  const started = Date.now();
  try {
    const stores = await listStores(admin);
    const ms = Date.now() - started;
    return { group: "Connections", name, detail: `${stores.length} stores`, state: ms > 3000 ? "warn" : "ok", ms };
  } catch {
    return { group: "Connections", name, detail: "Query failed", state: "down", ms: Date.now() - started };
  }
}

/** Which optional server settings are present. Values are never shown. */
function settingChecks(): HealthCheck[] {
  const has = (key: string) => Boolean(process.env[key]);
  const rows: { name: string; keys: string[]; why: string }[] = [
    { name: "Database service key", keys: ["SUPABASE_SERVICE_ROLE_KEY"], why: "control panel and scheduled jobs" },
    { name: "Scheduled jobs secret", keys: ["CRON_SECRET"], why: "reminders and backups" },
    { name: "Email (Resend)", keys: ["RESEND_API_KEY"], why: "booking emails and password resets" },
    { name: "SMS (Semaphore)", keys: ["SEMAPHORE_API_KEY"], why: "SMS confirmations and reminders" },
    { name: "Clinic web addresses", keys: ["CLOUDFLARE_ROUTES_TOKEN"], why: "automatic <clinic>.veltysolutions.com routes" },
    { name: "VELTYStudio link", keys: ["VELTY_PLATFORM_SECRET"], why: "Studios pages" },
    { name: "Sign-up bot check", keys: ["TURNSTILE_SECRET_KEY"], why: "free trial sign-up form" },
  ];
  return rows.map((row) => {
    const set = row.keys.every(has);
    return {
      group: "Settings" as const,
      name: row.name,
      detail: set ? `Set (${row.why})` : `Not set: ${row.why} will not work`,
      state: set ? ("ok" as const) : ("warn" as const),
    };
  });
}

export async function runHealthChecks(admin: PlatformAdmin): Promise<HealthCheck[]> {
  const [sites, care, studio, inventory] = await Promise.all([
    Promise.all(WATCHED_SITES.map(checkSite)),
    checkCareDatabase(admin),
    checkStudioApi(admin),
    INVENTORY_ENABLED ? checkInventory(admin) : Promise.resolve(null),
  ]);
  return [...sites, care, studio, ...(inventory ? [inventory] : []), ...(admin.mode === "demo" ? [] : settingChecks())];
}
