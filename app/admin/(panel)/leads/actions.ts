"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getPlatformAdmin } from "@/lib/admin/auth";
import { addLeadNote, createLead, isLeadStatus, updateLead } from "@/lib/admin/leads";
import { parseName } from "@/lib/admin/validate";
import { updateInventoryLeadStatus } from "@/lib/inventory/leads";
import { currentTime } from "@/lib/time";
import type { PlanTier } from "@/types/database";

export type LeadFormState = { status: "idle" | "ok" | "error"; message?: string; at?: number };

const NOT_ADMIN = "Only VELTYCare platform admins can manage leads.";

function error(message: string): LeadFormState {
  return { status: "error", message, at: Date.now() };
}

function text(form: FormData, name: string, max: number): string | null {
  const value = String(form.get(name) ?? "").trim().replace(/\s+/g, " ");
  return value ? value.slice(0, max) : null;
}

function count(form: FormData, name: string): number | null | "bad" {
  const value = String(form.get(name) ?? "").trim();
  if (!value) return null;
  return /^\d{1,3}$/.test(value) ? Number(value) : "bad";
}

function tier(form: FormData): PlanTier | null {
  const value = String(form.get("tier") ?? "");
  return value === "A" || value === "B" || value === "C" ? value : null;
}

/** 0917 123 4567 / +63 917… -> 09171234567, or "bad". Empty is allowed. */
function mobile(form: FormData): string | null | "bad" {
  const raw = String(form.get("mobile") ?? "").replace(/[\s()-]/g, "");
  if (!raw) return null;
  const value = raw.replace(/^\+?63/, "0");
  return /^09\d{9}$/.test(value) ? value : "bad";
}

export async function createLeadAction(_prev: LeadFormState, form: FormData): Promise<LeadFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error(NOT_ADMIN);

  const name = parseName(form.get("name"), "Contact name");
  const clinic = parseName(form.get("clinic"), "Clinic name");
  if (!name.ok) return error(name.error);
  if (!clinic.ok) return error(clinic.error);
  const phone = mobile(form);
  if (phone === "bad") return error("Enter a mobile number like 0917 123 4567.");
  const email = text(form, "email", 160);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return error("Enter a valid email, or leave it blank.");
  if (!phone && !email) return error("Add a mobile number or an email so we can follow up.");
  const doctors = count(form, "doctors");
  const branches = count(form, "branches");
  if (doctors === "bad" || branches === "bad") return error("Doctors and branches must be whole numbers.");

  const result = await createLead(
    admin,
    {
      name: name.value.slice(0, 100),
      clinic_name: clinic.value,
      specialty: text(form, "specialty", 40),
      city: text(form, "city", 80),
      mobile: phone,
      email: email?.toLowerCase() ?? null,
      doctors,
      branches,
      message: text(form, "message", 1000),
      interested_tier: tier(form),
    },
    currentTime(),
  );
  if (!result.ok || !result.id) return error(result.message);
  revalidatePath("/admin/leads");
  redirect(`/admin/leads/${result.id}`);
}

export async function updateLeadAction(_prev: LeadFormState, form: FormData): Promise<LeadFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error(NOT_ADMIN);
  const id = String(form.get("leadId") ?? "");
  const status = form.get("status");
  if (!isLeadStatus(status)) return error("Pick a status.");
  const followUp = String(form.get("followUp") ?? "");
  if (followUp && !/^\d{4}-\d{2}-\d{2}$/.test(followUp)) return error("Pick a valid follow-up date.");
  const lostReason = text(form, "lostReason", 200);
  if (status === "lost" && !lostReason) return error("Add a short reason the lead was lost.");

  const result = await updateLead(
    admin,
    id,
    { status, interested_tier: tier(form), next_follow_up_on: followUp || null, lost_reason: lostReason },
    currentTime(),
  );
  if (!result.ok) return error(result.message);
  revalidatePath("/admin/leads");
  revalidatePath(`/admin/leads/${id}`);
  return { status: "ok", message: result.message, at: Date.now() };
}

export async function addLeadNoteAction(_prev: LeadFormState, form: FormData): Promise<LeadFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error(NOT_ADMIN);
  const id = String(form.get("leadId") ?? "");
  const body = String(form.get("body") ?? "").trim().slice(0, 2000);
  if (!body) return error("Write a note first.");
  const result = await addLeadNote(admin, id, body, currentTime());
  if (!result.ok) return error(result.message);
  revalidatePath(`/admin/leads/${id}`);
  return { status: "ok", message: result.message, at: Date.now() };
}

/** Status change for a VELTY Inventory website request (plain form post, no client state). */
export async function setInventoryLeadStatusAction(form: FormData): Promise<void> {
  const admin = await getPlatformAdmin();
  if (!admin) return;
  const status = form.get("status");
  if (!isLeadStatus(status)) return;
  await updateInventoryLeadStatus(admin, String(form.get("leadId") ?? ""), status);
  revalidatePath("/admin/leads");
}
