import "server-only";

import { createClient } from "@supabase/supabase-js";

/**
 * Service-role client for the VELTY ERP (Business Management App) Supabase
 * project, a different project from VELTYCare's. BYPASSES Row-Level Security:
 * only call it after requirePlatformAdmin(). Server only.
 *
 * Env (server only):
 *   ERP_SUPABASE_URL                https://<erp-project>.supabase.co
 *   ERP_SUPABASE_SERVICE_ROLE_KEY   that project's service_role key
 */
export function isErpConnected(): boolean {
  return Boolean(process.env.ERP_SUPABASE_URL?.trim() && process.env.ERP_SUPABASE_SERVICE_ROLE_KEY?.trim());
}

export function createErpAdminClient() {
  const url = process.env.ERP_SUPABASE_URL?.trim();
  const key = process.env.ERP_SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new Error("Set ERP_SUPABASE_URL and ERP_SUPABASE_SERVICE_ROLE_KEY on the server.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
