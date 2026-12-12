"use server";

import { revalidatePath } from "next/cache";

import { isUuid } from "@/lib/records/rules";
import { logAudit } from "@/lib/staff/audit";
import { getStaffContext, type StaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentTime } from "@/lib/time";
import {
  connectClinicPayMongo,
  disconnectClinicPayMongo,
  loadVideoSettings,
  markConsultRefundedManually,
  refundConsult,
} from "@/lib/video/clinic-paymongo";
import { videoAvailability } from "@/lib/video/data";
import { ACCEPT_MAX_MINUTES, ACCEPT_MIN_MINUTES, FEE_MAX_PHP, FEE_MIN_PHP } from "@/lib/video/rules";

/** 035: the owner's video consultation settings, PayMongo connection and refunds. */

export type SettingsResult = { ok: true; message: string } | { ok: false; message: string };

async function ownerContext(): Promise<StaffContext | null> {
  const ctx = await getStaffContext();
  if (!ctx || ctx.role !== "owner" || videoAvailability(ctx) !== "ready") return null;
  return ctx;
}

const NOT_OWNER: SettingsResult = { ok: false, message: "Only the clinic owner can change video consultation settings." };

export async function saveVideoSettingsAction(input: { enabled: boolean; feePhp: number; acceptMinutes: number }): Promise<SettingsResult> {
  const ctx = await ownerContext();
  if (!ctx) return NOT_OWNER;
  const fee = Math.round(Number(input.feePhp) * 100) / 100;
  const minutes = Math.round(Number(input.acceptMinutes));
  if (!Number.isFinite(fee) || fee < FEE_MIN_PHP || fee > FEE_MAX_PHP) {
    return { ok: false, message: `Set a fee from ₱${FEE_MIN_PHP} to ₱${FEE_MAX_PHP.toLocaleString("en-PH")}.` };
  }
  if (!Number.isFinite(minutes) || minutes < ACCEPT_MIN_MINUTES || minutes > ACCEPT_MAX_MINUTES) {
    return { ok: false, message: `Pick ${ACCEPT_MIN_MINUTES} to ${ACCEPT_MAX_MINUTES} minutes.` };
  }
  const current = await loadVideoSettings(ctx.clinic.id);
  if (input.enabled && !current?.paymongo_secret_enc) {
    return { ok: false, message: "Connect your PayMongo account first, so patients can pay before the call." };
  }
  const db = createAdminClient();
  const { error } = await db.from("clinic_video_settings").upsert({
    clinic_id: ctx.clinic.id,
    enabled: input.enabled,
    fee_php: fee,
    accept_minutes: minutes,
    updated_by: ctx.userId,
    updated_at: new Date().toISOString(),
  });
  if (error) return { ok: false, message: "Could not save. Please try again." };
  if (!input.enabled) await db.from("doctor_presence").update({ status: "offline" }).eq("clinic_id", ctx.clinic.id);
  await logAudit(ctx, "video.settings_updated", "clinics", ctx.clinic.id, { enabled: input.enabled, fee_php: fee, accept_minutes: minutes }, currentTime());
  revalidatePath("/app", "layout");
  return { ok: true, message: input.enabled ? "Saved. Video consults are on." : "Saved. Video consults are off." };
}

export async function connectPayMongoAction(secretKey: string): Promise<SettingsResult> {
  const ctx = await ownerContext();
  if (!ctx) return NOT_OWNER;
  const result = await connectClinicPayMongo(ctx.clinic.id, String(secretKey ?? "").trim(), ctx.userId);
  if (!result.ok) return result;
  await logAudit(ctx, "video.paymongo_connected", "clinics", ctx.clinic.id, {}, currentTime());
  revalidatePath("/app/settings/video");
  return {
    ok: true,
    message: result.webhook
      ? "PayMongo is connected. Payments confirm automatically."
      : "PayMongo is connected. Payments confirm when the patient returns from paying (the automatic notice could not be set up).",
  };
}

export async function disconnectPayMongoAction(): Promise<SettingsResult> {
  const ctx = await ownerContext();
  if (!ctx) return NOT_OWNER;
  await disconnectClinicPayMongo(ctx.clinic.id, ctx.userId);
  await logAudit(ctx, "video.paymongo_disconnected", "clinics", ctx.clinic.id, {}, currentTime());
  revalidatePath("/app", "layout");
  return { ok: true, message: "PayMongo disconnected. Video consults are off." };
}

async function ownConsult(ctx: StaffContext, id: string) {
  if (!isUuid(id)) return null;
  const { data } = await createAdminClient().from("video_consults").select("*").eq("id", id).eq("clinic_id", ctx.clinic.id).maybeSingle();
  return data ?? null;
}

export async function refundConsultAction(consultId: string): Promise<SettingsResult> {
  const ctx = await ownerContext();
  if (!ctx) return NOT_OWNER;
  const consult = await ownConsult(ctx, consultId);
  if (!consult) return { ok: false, message: "This visit was not found." };
  const result = await refundConsult(consult, ctx.userId);
  if (!result.ok) return result;
  revalidatePath("/app/settings/video");
  return { ok: true, message: "Refund sent through PayMongo." };
}

export async function markRefundedAction(consultId: string): Promise<SettingsResult> {
  const ctx = await ownerContext();
  if (!ctx) return NOT_OWNER;
  const consult = await ownConsult(ctx, consultId);
  if (!consult) return { ok: false, message: "This visit was not found." };
  const result = await markConsultRefundedManually(consult, ctx.userId);
  if (!result.ok) return result;
  revalidatePath("/app/settings/video");
  return { ok: true, message: "Marked as refunded." };
}
