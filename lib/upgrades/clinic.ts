import "server-only";

import type { ClinicAddonRow, ClinicUpgradeRequestRow, SmsCreditLedgerRow } from "@/types/database";
import { demoSmsLedger } from "@/lib/demo/sms-ledger-store";
import { demoClinicAddons, demoRequestUpgrade, demoUpgradeRequests } from "@/lib/demo/upgrade-store";
import { UPGRADE_CATALOG, type UpgradeCode } from "@/lib/plans";
import type { StaffContext } from "@/lib/staff/context";
import { createClient } from "@/lib/supabase/server";

/**
 * The clinic side of add-ons (014): what is on, what the owner has asked
 * for, and the Upgrade Modal's request. Applying stays with VELTY Solutions
 * after payment (/admin).
 */

export type ClinicUpgradeState = {
  addons: ClinicAddonRow[];
  openRequests: ClinicUpgradeRequestRow[];
};

export async function getClinicUpgradeState(ctx: StaffContext): Promise<ClinicUpgradeState> {
  if (ctx.mode === "demo") {
    return {
      addons: demoClinicAddons(ctx.clinic.id),
      openRequests: demoUpgradeRequests(ctx.clinic.id).filter((row) => row.status === "open"),
    };
  }
  const supabase = await createClient();
  if (!supabase) return { addons: [], openRequests: [] };
  const [addons, requests] = await Promise.all([
    supabase.from("clinic_addons").select("*").eq("clinic_id", ctx.clinic.id),
    // RLS: owners only; other roles get an empty list.
    supabase.from("clinic_upgrade_requests").select("*").eq("clinic_id", ctx.clinic.id).eq("status", "open"),
  ]);
  return {
    addons: (addons.data ?? []) as ClinicAddonRow[],
    openRequests: (requests.data ?? []) as ClinicUpgradeRequestRow[],
  };
}

/** 019: the owner's SMS credit history, newest first. Empty for other roles (RLS). */
export async function getSmsLedger(ctx: StaffContext, limit = 20): Promise<SmsCreditLedgerRow[]> {
  if (ctx.role !== "owner") return [];
  if (ctx.mode === "demo") return demoSmsLedger(ctx.clinic.id, limit);
  const supabase = await createClient();
  if (!supabase) return [];
  const { data } = await supabase
    .from("sms_credit_ledger")
    .select("*")
    .eq("clinic_id", ctx.clinic.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as SmsCreditLedgerRow[];
}

export type RequestResult = { ok: true; message: string } | { ok: false; message: string };

export async function requestUpgrade(
  ctx: StaffContext,
  code: UpgradeCode,
  quantity: number,
  note: string | null,
  now: Date,
): Promise<RequestResult> {
  if (ctx.role !== "owner") return { ok: false, message: "Only the clinic owner can request add-ons. Ask your owner to do it." };
  const item = UPGRADE_CATALOG[code];
  const qty = item.stackable ? quantity : 1;
  if (!Number.isInteger(qty) || qty < 1 || qty > 20) return { ok: false, message: "Quantity must be from 1 to 20." };
  const done = {
    ok: true as const,
    message: `Request sent for ${item.name}. VELTY Solutions will message you with payment details (GCash or bank transfer) and switch it on once paid.`,
  };
  if (ctx.mode === "demo") {
    demoRequestUpgrade(ctx.clinic.id, code, qty, note, ctx.userId, now);
    return done;
  }
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Sign-in is not configured." };
  const { error } = await supabase.rpc("request_clinic_upgrade", {
    p_clinic_id: ctx.clinic.id,
    p_code: code,
    p_quantity: qty,
    p_note: note,
  });
  if (error) return { ok: false, message: "The request could not be sent. Please try again." };
  return done;
}
