import "server-only";

import type { StaffContext } from "@/lib/staff/context";
import { createClient } from "@/lib/supabase/server";

import type { SupportMode, SupportRequester, SupportTenant } from "./store";

/**
 * Who is asking for support from VELTY Care: the clinic (tenant) and the signed-in
 * staff member. The owner sees every ticket of the clinic; other staff see their own.
 */
export type CareSupportCaller = {
  mode: SupportMode;
  tenant: SupportTenant;
  requester: SupportRequester;
  /** null = sees all the clinic's tickets (owner). */
  onlyOwnTickets: string | null;
};

export async function careSupportCaller(ctx: StaffContext): Promise<CareSupportCaller | null> {
  const tenant: SupportTenant = { product: "care", id: ctx.clinic.id, name: ctx.clinic.name };
  const onlyOwnTickets = ctx.role === "owner" ? null : ctx.userId;
  if (ctx.mode === "demo") {
    return {
      mode: "demo",
      tenant,
      requester: { userId: ctx.userId, name: "Demo owner", email: "owner@example.com", role: ctx.role },
      onlyOwnTickets,
    };
  }
  const supabase = await createClient();
  if (!supabase) return null;
  const { data: claims } = await supabase.auth.getClaims();
  const email = typeof claims?.claims?.email === "string" ? claims.claims.email : null;
  if (!email) return null;
  const { data: member } = await supabase
    .from("clinic_members")
    .select("display_name")
    .eq("clinic_id", ctx.clinic.id)
    .eq("user_id", ctx.userId)
    .maybeSingle();
  return {
    mode: "supabase",
    tenant,
    requester: { userId: ctx.userId, name: member?.display_name ?? null, email, role: ctx.role },
    onlyOwnTickets,
  };
}
