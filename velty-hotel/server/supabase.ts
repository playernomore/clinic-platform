import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Env } from "./env";
import { resolvePropertySlug } from "./tenant";

/** Service-role client: bypasses RLS, so only public-safe columns may leave a Function. */
export function serviceClient(env: Env): SupabaseClient {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type PublicProperty = {
  id: string;
  slug: string;
  name: string;
  property_type: "hotel" | "resort" | "transient";
  address: string | null;
  check_in_time: string | null;
  check_out_time: string | null;
  deposit_percent: number;
  payment_instructions: string | null;
  is_vat_registered: boolean;
  has_ical_sync: boolean;
  has_dot_reports: boolean;
};

const PUBLIC_COLUMNS =
  "id, slug, name, property_type, address, check_in_time, check_out_time, deposit_percent, payment_instructions, is_vat_registered, has_ical_sync, has_dot_reports";

export async function loadPropertyForRequest(request: Request, env: Env): Promise<PublicProperty | null> {
  const slug = resolvePropertySlug(request, env.ROOT_DOMAIN ?? "veltysolutions.com");
  if (!slug) return null;
  const { data, error } = await serviceClient(env).from("properties").select(PUBLIC_COLUMNS).eq("slug", slug).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as PublicProperty | null) ?? null;
}

export type StaffRole = "owner" | "manager" | "frontdesk" | "housekeeping";

/** The signed-in staff member behind a `Authorization: Bearer <jwt>` header, if they belong to the property. */
export async function staffForProperty(
  request: Request,
  env: Env,
  propertyId: string,
): Promise<{ userId: string; role: StaffRole } | null> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const admin = serviceClient(env);
  const { data: user } = await admin.auth.getUser(token);
  if (!user.user) return null;
  const { data } = await admin
    .from("property_members")
    .select("user_id, role")
    .eq("property_id", propertyId)
    .eq("user_id", user.user.id)
    .eq("is_active", true)
    .maybeSingle();
  return data ? { userId: user.user.id, role: data.role as StaffRole } : null;
}
