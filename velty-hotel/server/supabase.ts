import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Env } from "./env";
import { resolvePropertySlug } from "./tenant";

/**
 * Service-role client on the `hotel` schema: bypasses RLS, so only
 * public-safe columns may leave a Function.
 */
export function serviceClient(env: Env): SupabaseClient {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: "hotel" },
  }) as unknown as SupabaseClient;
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
  /** From the tenant's package (VELTY Admin core), not stored on the property. */
  has_ical_sync: boolean;
  has_dot_reports: boolean;
  entitlements: Entitlements;
};

/** What the screens show or hide; hotel.property_entitlements(). */
export type Entitlements = {
  tier: "A" | "B" | "C";
  status: "trial" | "active" | "grace" | "suspended";
  can_write: boolean;
  max_rooms: number;
  max_desk_seats: number | null;
  ical_sync: boolean;
  dot_reports: boolean;
  lgu_reports: boolean;
  folio_dine_sync: boolean;
  drive_backup: "none" | "daily" | "realtime";
};

const PUBLIC_COLUMNS =
  "id, slug, name, property_type, address, check_in_time, check_out_time, deposit_percent, payment_instructions, is_vat_registered";

export async function loadPropertyForRequest(request: Request, env: Env): Promise<PublicProperty | null> {
  const slug = resolvePropertySlug(request);
  if (!slug) return null;
  const db = serviceClient(env);
  const { data, error } = await db.from("properties").select(PUBLIC_COLUMNS).eq("slug", slug).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const { data: ent, error: entError } = await db.rpc("property_entitlements", { p_property_id: data.id });
  if (entError || !ent) throw new Error(entError?.message ?? "entitlements_unavailable");
  const entitlements = ent as Entitlements;
  return {
    ...(data as Omit<PublicProperty, "has_ical_sync" | "has_dot_reports" | "entitlements">),
    has_ical_sync: entitlements.ical_sync,
    has_dot_reports: entitlements.dot_reports,
    entitlements,
  };
}

/** The signed-in Supabase user behind `Authorization: Bearer <jwt>`, if any. */
export async function userFromRequest(request: Request, env: Env): Promise<{ id: string; email: string | null } | null> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await serviceClient(env).auth.getUser(token);
  return data.user ? { id: data.user.id, email: data.user.email ?? null } : null;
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
