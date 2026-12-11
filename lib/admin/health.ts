import "server-only";

import type { PlatformAdmin } from "@/lib/admin/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { inventorySource, listStores } from "@/lib/inventory/data";
import { isErpConnected } from "@/lib/erp/client";
import { listErpBusinesses } from "@/lib/erp/data";
import { INVENTORY_SHOWN } from "@/lib/admin/products";
import { isStudioConnected, listControlStudios } from "@/lib/products/studio";
import { backupBucket, readLatestBackup, type BackupManifest, type BackupProduct } from "@/lib/backup/database-export";

/**
 * Live checks for the control panel's Health page, run when the page loads
 * (no stored history yet). Each check has an 8-second limit and never throws.
 */

export type HealthState = "ok" | "warn" | "down" | "off";

export type HealthCheck = {
  group: "Sites" | "Connections" | "Backups" | "Settings";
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
  { name: "VELTY ERP app", url: "https://business.veltysolutions.com/" },
  { name: "VELTYCare demo", url: "https://demo.care.veltysolutions.com/" },
  { name: "VELTYStudio demo", url: "https://demo.studio.veltysolutions.com/" },
  { name: "VELTY Solutions website", url: "https://veltysolutions.com/" },
  { name: "Status page", url: "https://status.veltysolutions.com/" },
];

/** Public status page (velty-website/status, its own Worker). */
export const STATUS_PAGE_URL = "https://status.veltysolutions.com/";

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

async function checkErp(admin: PlatformAdmin): Promise<HealthCheck> {
  const name = "VELTY ERP database";
  if (admin.mode === "demo") return { group: "Connections", name, detail: "Demo mode: not checked", state: "off" };
  if (!isErpConnected()) return { group: "Connections", name, detail: "Not connected: set ERP_SUPABASE_URL and its service key", state: "off" };
  const started = Date.now();
  const result = await listErpBusinesses(admin);
  const ms = Date.now() - started;
  return result.ok
    ? { group: "Connections", name, detail: `${result.data.length} businesses`, state: ms > 3000 ? "warn" : "ok", ms }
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function backupRow(name: string, manifest: BackupManifest | null, now: number): HealthCheck {
  const group = "Backups" as const;
  if (!manifest) return { group, name, detail: "No backup yet: runs nightly at 2:30 AM (Manila)", state: "warn" };
  const hours = (now - Date.parse(manifest.finished_at)) / 3_600_000;
  const when = new Date(manifest.finished_at).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  if (!manifest.ok) return { group, name, detail: `Last run failed (${when}): ${manifest.error ?? "unknown error"}`, state: "down" };
  const detail = `${when} · ${manifest.tables.length} tables · ${manifest.total_rows.toLocaleString("en-PH")} rows · ${formatBytes(manifest.total_bytes)}`;
  return { group, name, detail: hours > 50 ? `Stale: ${detail}` : detail, state: hours > 50 ? "down" : hours > 26 ? "warn" : "ok" };
}

/** Nightly database copies in R2 (lib/backup/database-export.ts), both apps. */
async function backupChecks(admin: PlatformAdmin): Promise<HealthCheck[]> {
  if (admin.mode === "demo") return [];
  if (!(await backupBucket())) {
    return [{ group: "Backups", name: "Database backups (R2)", detail: "Not set up: create the R2 bucket velty-backups and redeploy", state: "off" }];
  }
  const products: [BackupProduct, string][] = [
    ["care", "VELTYCare database"],
    ["studio", "VELTYStudio database"],
    ...(isErpConnected() ? ([["erp", "Business Management App database"]] as [BackupProduct, string][]) : []),
  ];
  const now = Date.now();
  const manifests = await Promise.all(products.map(([product]) => readLatestBackup(product)));
  return [
    ...products.map(([, name], i) => backupRow(name, manifests[i], now)),
    { group: "Backups", name: "Supabase daily backups", detail: "Kept 7 days by Supabase (Pro plan), restore in the Supabase dashboard", state: "ok" },
  ];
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
  const [sites, care, studio, erp, inventory, backups] = await Promise.all([
    Promise.all(WATCHED_SITES.map(checkSite)),
    checkCareDatabase(admin),
    checkStudioApi(admin),
    checkErp(admin),
    INVENTORY_SHOWN ? checkInventory(admin) : Promise.resolve(null),
    backupChecks(admin),
  ]);
  return [
    ...sites,
    care,
    studio,
    erp,
    ...(inventory ? [inventory] : []),
    ...backups,
    ...(admin.mode === "demo" ? [] : settingChecks()),
  ];
}
