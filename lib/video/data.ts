import "server-only";

import { hasVideoConsult } from "@/lib/plans";
import { hasSecretKey } from "@/lib/security/secret-box";
import type { StaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type { PresenceStatus, VideoConsultRow } from "@/types/database";
import { confirmConsultPayment, loadVideoSettings } from "./clinic-paymongo";
import { realtimeKitConfigured } from "./realtimekit";
import { PRESENCE_STALE_MS, type PatientRoomView } from "./rules";
import { hashJoinToken } from "./tokens";

/**
 * 035: what the clinic app knows about online video consultation.
 *   not_in_plan   Package A without the add-on
 *   demo          the in-memory demo (no database, no payments, no video)
 *   not_ready     VELTY has not set the video provider or secret key yet
 *   ready         the clinic can set it up and use it
 */
export type VideoAvailability = "not_in_plan" | "demo" | "not_ready" | "ready";

export function videoAvailability(ctx: StaffContext): VideoAvailability {
  if (!hasVideoConsult(ctx.clinic)) return "not_in_plan";
  if (ctx.mode === "demo" || !isSupabaseConfigured()) return "demo";
  if (!realtimeKitConfigured() || !hasSecretKey()) return "not_ready";
  return "ready";
}

export type OwnerVideoSettings = {
  enabled: boolean;
  feePhp: number;
  acceptMinutes: number;
  payMongo: { connected: boolean; live: boolean; keyHint: string | null; webhook: boolean; connectedAt: string | null };
};

export async function getOwnerVideoSettings(ctx: StaffContext): Promise<OwnerVideoSettings> {
  const row = ctx.mode === "demo" ? null : await loadVideoSettings(ctx.clinic.id);
  return {
    enabled: row?.enabled ?? false,
    feePhp: row ? Number(row.fee_php) : 500,
    acceptMinutes: row?.accept_minutes ?? 15,
    payMongo: {
      connected: !!row?.paymongo_secret_enc,
      live: !!row?.paymongo_live,
      keyHint: row?.paymongo_key_hint ?? null,
      webhook: !!row?.paymongo_webhook_id,
      connectedAt: row?.paymongo_connected_at ?? null,
    },
  };
}

/** Whether the clinic has switched video consults on (any staff member may ask). */
export async function videoEnabled(ctx: StaffContext): Promise<boolean> {
  if (videoAvailability(ctx) !== "ready") return false;
  const row = await loadVideoSettings(ctx.clinic.id);
  return !!row?.enabled;
}

export type MyPresence = {
  memberId: string | null;
  status: PresenceStatus;
  /** Why this person can't go online, or null. */
  blocked: "not_clinician" | "prc_required" | null;
};

export async function getMyPresence(ctx: StaffContext, now: Date): Promise<MyPresence> {
  if (ctx.role === "secretary") return { memberId: null, status: "offline", blocked: "not_clinician" };
  const supabase = await createClient();
  if (!supabase) return { memberId: null, status: "offline", blocked: null };
  const { data: member } = await supabase
    .from("clinic_members")
    .select("id, prc_number")
    .eq("clinic_id", ctx.clinic.id)
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (!member) return { memberId: null, status: "offline", blocked: "not_clinician" };
  const { data: presence } = await supabase.from("doctor_presence").select("status, last_seen_at").eq("member_id", member.id).maybeSingle();
  const fresh = presence && now.getTime() - new Date(presence.last_seen_at).getTime() < PRESENCE_STALE_MS;
  return {
    memberId: member.id,
    status: fresh ? presence.status : "offline",
    blocked: member.prc_number?.trim() ? null : "prc_required",
  };
}

export type StaffConsult = VideoConsultRow & { doctorName: string | null };

/** Open video visits plus the last day's finished ones. Sweeps expiries first. */
export async function listClinicConsults(ctx: StaffContext, now: Date): Promise<StaffConsult[]> {
  if (ctx.mode === "demo" || !isSupabaseConfigured()) return [];
  await createAdminClient().rpc("video_consult_sweep", { p_clinic_id: ctx.clinic.id });
  const supabase = await createClient();
  if (!supabase) return [];
  const since = new Date(now.getTime() - 24 * 3600_000).toISOString();
  const { data } = await supabase
    .from("video_consults")
    .select("*")
    .eq("clinic_id", ctx.clinic.id)
    .or(`status.in.(waiting,in_call,refund_due),created_at.gte.${since}`)
    .neq("status", "pending_payment")
    .order("created_at", { ascending: false })
    .limit(100);
  const rows = data ?? [];
  const names = await doctorNames(rows.map((r) => r.member_id));
  return rows.map((row) => ({ ...row, doctorName: row.member_id ? (names.get(row.member_id) ?? null) : null }));
}

export async function getConsultForAppointment(ctx: StaffContext, appointmentId: string): Promise<VideoConsultRow | null> {
  if (ctx.mode === "demo" || !isSupabaseConfigured()) return null;
  const supabase = await createClient();
  if (!supabase) return null;
  const { data } = await supabase.from("video_consults").select("*").eq("clinic_id", ctx.clinic.id).eq("appointment_id", appointmentId).maybeSingle();
  return data ?? null;
}

export async function getClinicConsult(ctx: StaffContext, id: string): Promise<VideoConsultRow | null> {
  if (ctx.mode === "demo" || !isSupabaseConfigured()) return null;
  const supabase = await createClient();
  if (!supabase) return null;
  const { data } = await supabase.from("video_consults").select("*").eq("clinic_id", ctx.clinic.id).eq("id", id).maybeSingle();
  return data ?? null;
}

async function doctorNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map();
  const { data } = await createAdminClient().from("clinic_members").select("id, display_name").in("id", unique);
  return new Map((data ?? []).map((m) => [m.id, m.display_name?.trim() || "Doctor"]));
}

export type PatientRoom = { consult: VideoConsultRow; view: PatientRoomView; clinic: { id: string; slug: string; name: string } };

/**
 * The patient's waiting room, by the token in their link (server only).
 * Expires old requests, and confirms a payment PayMongo already took.
 */
export async function getPatientRoom(token: string): Promise<PatientRoom | null> {
  if (!isSupabaseConfigured()) return null;
  const db = createAdminClient();
  const { data: found } = await db.from("video_consults").select("*").eq("join_hash", hashJoinToken(token)).maybeSingle();
  if (!found) return null;
  await db.rpc("video_consult_sweep", { p_clinic_id: found.clinic_id });
  let consult = (await db.from("video_consults").select("*").eq("id", found.id).single()).data ?? found;
  if (consult.status === "pending_payment" || (consult.status === "expired" && !consult.paid_at)) {
    consult = await confirmConsultPayment(consult);
  }

  const [{ data: clinic }, { data: doctor }, settings] = await Promise.all([
    db.from("clinics").select("id, slug, name").eq("id", consult.clinic_id).single(),
    consult.member_id
      ? db.from("clinic_members").select("display_name, prc_number").eq("id", consult.member_id).maybeSingle()
      : Promise.resolve({ data: null }),
    loadVideoSettings(consult.clinic_id),
  ]);
  if (!clinic) return null;

  let ahead = 0;
  if (consult.status === "waiting" && consult.member_id && consult.waiting_since) {
    const { count } = await db
      .from("video_consults")
      .select("id", { count: "exact", head: true })
      .eq("member_id", consult.member_id)
      .in("status", ["waiting", "in_call"])
      .lt("waiting_since", consult.waiting_since);
    ahead = count ?? 0;
  }

  return {
    consult,
    clinic,
    view: {
      status: consult.status,
      source: consult.source,
      doctorName: doctor?.display_name?.trim() || null,
      doctorPrc: doctor?.prc_number?.trim() || null,
      clinicName: clinic.name,
      ahead,
      feePhp: consult.fee_php == null ? null : Number(consult.fee_php),
      needsConsent: !consult.consent_at,
      acceptMinutes: consult.source === "on_demand" ? (settings?.accept_minutes ?? null) : null,
      waitingSince: consult.waiting_since,
    },
  };
}
