import "server-only";

import { createClient } from "@supabase/supabase-js";

/**
 * Service-role client for the VELTY Inventory Supabase project, a different
 * project from VELTY Care's. BYPASSES Row-Level Security: only call it after
 * requirePlatformAdmin(). Server only.
 *
 * Env (server only):
 *   INVENTORY_SUPABASE_URL                https://<inventory-project>.supabase.co
 *   INVENTORY_SUPABASE_SERVICE_ROLE_KEY   that project's service_role key
 */
export function isInventoryConnected(): boolean {
  return Boolean(process.env.INVENTORY_SUPABASE_URL?.trim() && process.env.INVENTORY_SUPABASE_SERVICE_ROLE_KEY?.trim());
}

export function createInventoryAdminClient() {
  const url = process.env.INVENTORY_SUPABASE_URL?.trim();
  const key = process.env.INVENTORY_SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new Error("Set INVENTORY_SUPABASE_URL and INVENTORY_SUPABASE_SERVICE_ROLE_KEY on the server.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
