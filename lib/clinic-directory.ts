import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import type { Database, PublicClinic } from "@/types/database";
import { demoPublicClinic } from "./demo/clinic-registry";
import { getSupabasePublicEnv } from "./supabase/env";

/**
 * Public, cookie-less clinic lookup via the `get_public_clinic` RPC.
 * Safe to call from proxy.ts and from public pages. Falls back to the
 * built-in demo registry (lib/demo/clinic-registry.ts) when Supabase is not configured or unreachable.
 */
async function lookup(args: { p_slug?: string; p_domain?: string }): Promise<PublicClinic | null> {
  const env = getSupabasePublicEnv();
  if (env) {
    const supabase = createSupabaseClient<Database>(env.url, env.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase.rpc("get_public_clinic", args);
    if (!error) return data?.[0] ?? null;
    console.error("get_public_clinic failed", error.message);
  }

  // Demo mode: the editable in-memory registry (starts as the 3 demo tenants).
  return demoPublicClinic({ slug: args.p_slug, domain: args.p_domain });
}

export function getPublicClinicBySlug(slug: string) {
  return lookup({ p_slug: slug.toLowerCase() });
}

export function getPublicClinicByDomain(domain: string) {
  return lookup({ p_domain: domain.toLowerCase() });
}
