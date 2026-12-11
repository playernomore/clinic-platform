import "server-only";

import { createClient } from "@supabase/supabase-js";

/**
 * Service-role client for the VELTY ERP (Business Management App) Supabase
 * project, a different project from VELTY Care's. BYPASSES Row-Level Security:
 * only call it after requirePlatformAdmin(). Server only.
 *
 * Env (server only):
 *   ERP_SUPABASE_URL                https://<erp-project>.supabase.co
 *   ERP_SUPABASE_SERVICE_ROLE_KEY   that project's service_role key
 * When these are not set, the retired VELTY Inventory project's settings
 * (INVENTORY_SUPABASE_URL / INVENTORY_SUPABASE_SERVICE_ROLE_KEY) are used:
 * on 2026-12-11 that Supabase project (velty-inventory) became the Business
 * Management App's database.
 */
function erpEnv(): { url: string | undefined; key: string | undefined } {
  const url = process.env.ERP_SUPABASE_URL?.trim();
  const key = process.env.ERP_SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url && key) return { url, key };
  return {
    url: process.env.INVENTORY_SUPABASE_URL?.trim(),
    key: process.env.INVENTORY_SUPABASE_SERVICE_ROLE_KEY?.trim(),
  };
}

export function isErpConnected(): boolean {
  const { url, key } = erpEnv();
  return Boolean(url && key);
}

export function createErpAdminClient() {
  const { url, key } = erpEnv();
  if (!url || !key) throw new Error("Set ERP_SUPABASE_URL and ERP_SUPABASE_SERVICE_ROLE_KEY on the server.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
