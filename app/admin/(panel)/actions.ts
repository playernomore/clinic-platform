"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getPlatformAdmin } from "@/lib/admin/auth";
import {
  adminInviteMember,
  adminSetMemberActive,
  changePackage,
  createClinic,
  getClinic,
  setClinicStatus,
  switchOnClinicAddress,
  convertTrial,
  extendTrial,
  setBillingAddon,
  setReportsAddon,
  adjustSmsCredits,
  updateClinicDetails,
} from "@/lib/admin/data";
import { runImport, type ImportResult } from "@/lib/admin/imports";
import { markLeadConverted } from "@/lib/admin/leads";
import { applyUpgrade, declineUpgradeRequest, getClinicUpgrades, removeAddon } from "@/lib/admin/upgrades";
import { STORAGE_ADDON_BYTES, UPGRADE_CATALOG, isUpgradeCode } from "@/lib/plans";
import { previewReminders, type ReminderPreview } from "@/lib/notify/reminders";
import {
  parseDomain,
  parseEmail,
  parseName,
  parseQuotaGb,
  parseRole,
  parseSeats,
  parseSlug,
  parseStatus,
  parseTier,
} from "@/lib/admin/validate";
import { packageDefaults } from "@/lib/settings/limits";
import { currentTime } from "@/lib/time";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPayment, recordManualPayment, sendReceipt } from "@/lib/subscription/data";
import { approveProof, rejectProof } from "@/lib/subscription/proofs";
import { MANUAL_METHODS, formatManilaDay, isBillingCycle } from "@/lib/subscription/rules";

export type AdminFormState = {
  status: "idle" | "ok" | "error";
  message?: string;
  blockers?: string[];
  warnings?: string[];
  at?: number;
};

function error(message: string): AdminFormState {
  return { status: "error", message, at: Date.now() };
}

function optionalText(value: FormDataEntryValue | null, max: number): string | null {
  const text = String(value ?? "").trim();
  return text ? text.slice(0, max) : null;
}

export async function createClinicAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can create clinics.");

  const name = parseName(form.get("name"));
  const slug = parseSlug(form.get("slug"));
  const tier = parseTier(form.get("tier"));
  const domain = parseDomain(form.get("customDomain"));
  const email = parseEmail(form.get("ownerEmail"));
  for (const parsed of [name, slug, tier, domain, email]) if (!parsed.ok) return error(parsed.error);
  if (!name.ok || !slug.ok || !tier.ok || !domain.ok || !email.ok) return error("Check the form.");
  if (domain.value && tier.value === "A") return error("Custom domains come with Package B and C. Package A uses the clinic's VELTY Care address.");

  const result = await createClinic(
    admin,
    {
      name: name.value,
      slug: slug.value,
      tier: tier.value,
      customDomain: domain.value,
      ownerEmail: email.value,
      specialty: optionalText(form.get("specialty"), 80),
      city: optionalText(form.get("city"), 80),
      limits: packageDefaults(tier.value),
    },
    currentTime(),
  );
  if (!result.ok || !result.id) return error(result.message);
  const leadId = String(form.get("leadId") ?? "");
  if (leadId) {
    await markLeadConverted(admin, leadId, { id: result.id, name: name.value }, currentTime());
    revalidatePath("/admin/leads");
  }
  revalidatePath("/admin", "layout");
  redirect(`/admin/clinics/${result.id}?created=1`);
}

export async function changePackageAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can change packages.");
  const clinicId = String(form.get("clinicId") ?? "");
  const tier = parseTier(form.get("tier"));
  if (!tier.ok) return error(tier.error);

  // Paid Extra Doctor and Extra Storage add-ons stay on top of the package defaults.
  const defaults = packageDefaults(tier.value);
  const extras = (await getClinicUpgrades(admin, clinicId)).addons;
  const extra = (code: string) => extras.find((row) => row.code === code)?.quantity ?? 0;
  defaults.max_doctors = Math.min(999, defaults.max_doctors + extra("addon_extra_doctor"));
  defaults.storage_quota_bytes += STORAGE_ADDON_BYTES * extra("addon_storage_25gb");
  let change = { ...defaults };
  if (form.get("override") === "on") {
    const doctors = parseSeats(form.get("maxDoctors"), "Doctor seats");
    const staff = parseSeats(form.get("maxStaff"), "Staff seats");
    const quota = parseQuotaGb(form.get("quotaGb"));
    for (const parsed of [doctors, staff, quota]) if (!parsed.ok) return error(parsed.error);
    if (!doctors.ok || !staff.ok || !quota.ok) return error("Check the limits.");
    change = { ...change, max_doctors: doctors.value, max_staff: staff.value, storage_quota_bytes: quota.value };
  }
  change.drive_sync_enabled = tier.value !== "A" && form.get("driveSync") === "on";

  const result = await changePackage(admin, clinicId, change, currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin", "layout");
  return {
    status: result.ok ? "ok" : "error",
    message: result.message,
    blockers: result.blockers,
    warnings: result.warnings,
    at: Date.now(),
  };
}

export async function updateDetailsAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can change clinic details.");
  const clinicId = String(form.get("clinicId") ?? "");
  const name = parseName(form.get("name"));
  const domain = parseDomain(form.get("customDomain"));
  if (!name.ok) return error(name.error);
  if (!domain.ok) return error(domain.error);
  const result = await updateClinicDetails(admin, clinicId, { name: name.value, custom_domain: domain.value }, currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

export async function adjustSmsCreditsAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can change SMS credits.");
  const clinicId = String(form.get("clinicId") ?? "");
  const raw = String(form.get("delta") ?? "").replace(/[,\s]/g, "");
  const delta = /^[+-]?\d{1,6}$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(delta) || delta === 0) return error("Enter a whole number of credits, like 100 or -50.");
  const result = await adjustSmsCredits(admin, clinicId, delta, String(form.get("note") ?? ""), currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin", "layout");
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

export async function setReportsAddonAction(clinicId: string, enabled: boolean): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can change add-ons.");
  const result = await setReportsAddon(admin, clinicId, enabled === true, currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin", "layout");
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

export async function setBillingAddonAction(clinicId: string, enabled: boolean): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can change add-ons.");
  const result = await setBillingAddon(admin, clinicId, enabled === true, currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin", "layout");
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

export async function previewRemindersAction(
  clinicId: string,
): Promise<{ ok: true; preview: ReminderPreview } | { ok: false; message: string }> {
  const admin = await getPlatformAdmin();
  if (!admin) return { ok: false, message: "Only VELTY Care platform admins can preview reminders." };
  const preview = await previewReminders(clinicId, currentTime());
  return preview ? { ok: true, preview } : { ok: false, message: "Clinic not found." };
}

export async function setStatusAction(clinicId: string, rawStatus: string): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can suspend clinics.");
  const status = parseStatus(rawStatus);
  if (!status.ok) return error(status.error);
  const result = await setClinicStatus(admin, clinicId, status.value, currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin", "layout");
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

export async function switchOnAddressAction(clinicId: string): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can switch on web addresses.");
  const result = await switchOnClinicAddress(admin, clinicId, currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

export async function convertTrialAction(clinicId: string, rawTier: string): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can convert trials.");
  const tier = parseTier(rawTier);
  if (!tier.ok) return error(tier.error);
  const result = await convertTrial(admin, clinicId, tier.value, currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin", "layout");
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

export async function extendTrialAction(clinicId: string): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can extend trials.");
  const result = await extendTrial(admin, clinicId, currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin", "layout");
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

export async function adminInviteAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can add staff here.");
  const clinicId = String(form.get("clinicId") ?? "");
  const email = parseEmail(form.get("email"));
  const role = parseRole(form.get("role"));
  if (!email.ok) return error(email.error);
  if (!role.ok) return error(role.error);
  const result = await adminInviteMember(admin, clinicId, email.value, role.value, currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

export async function adminMemberActiveAction(clinicId: string, memberId: string, active: boolean): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can change staff here.");
  const result = await adminSetMemberActive(admin, clinicId, memberId, active, currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

// -----------------------------------------------------------------------------
// 014: add-ons and Done-For-You services
// -----------------------------------------------------------------------------

export async function applyUpgradeAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can apply add-ons.");
  const clinicId = String(form.get("clinicId") ?? "");
  const code = form.get("code");
  if (!isUpgradeCode(code)) return error("Pick an add-on or service.");
  const quantity = Number(form.get("quantity") ?? 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) return error("Quantity must be a whole number from 1 to 20.");
  if (form.get("paid") !== "on") return error("Tick the box to confirm the clinic has paid.");
  const now = currentTime();
  const clinic = await getClinic(admin, clinicId, now);
  if (!clinic) return error("Clinic not found.");
  const result = await applyUpgrade(
    admin,
    {
      clinicId,
      clinicName: clinic.clinic.name,
      code,
      quantity: UPGRADE_CATALOG[code].stackable ? quantity : 1,
      reference: optionalText(form.get("reference"), 120),
    },
    now,
  );
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin", "layout");
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

export async function removeAddonAction(clinicId: string, code: string): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can stop add-ons.");
  if (!isUpgradeCode(code)) return error("Unknown add-on.");
  const result = await removeAddon(admin, clinicId, code, 1, currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin", "layout");
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

export async function declineUpgradeRequestAction(clinicId: string, requestId: string): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Care platform admins can decline requests.");
  const result = await declineUpgradeRequest(admin, requestId, currentTime());
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin", "layout");
  return { status: result.ok ? "ok" : "error", message: result.message, at: Date.now() };
}

/** 020: Done-For-You CSV import (patients or medicine stock). Rows were parsed in the browser. */
export async function importCsvAction(
  clinicId: string,
  kind: string,
  rows: Record<string, string>[],
  dryRun: boolean,
): Promise<ImportResult> {
  const admin = await getPlatformAdmin();
  if (!admin) return { ok: false, message: "Only VELTY Care platform admins can import." };
  if (kind !== "patients" && kind !== "medicines") return { ok: false, message: "Pick what to import." };
  const result = await runImport(admin, clinicId, kind, rows, dryRun !== false, currentTime());
  if (result.ok && !result.report.dryRun) revalidatePath(`/admin/clinics/${clinicId}`);
  return result;
}

// -----------------------------------------------------------------------------
// 024: subscription payments recorded by hand (GCash, bank transfer, cash)
// -----------------------------------------------------------------------------

export async function recordPaymentAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Control Panel staff can record payments.");
  if (admin.mode === "demo") return error("Payments can't be recorded in the demo.");
  const clinicId = String(form.get("clinicId") ?? "");
  const cycle = form.get("cycle");
  if (!isBillingCycle(cycle)) return error("Choose monthly or yearly.");
  const amount = Math.round(Number(form.get("amount")) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return error("Enter the amount received in pesos.");
  const method = String(form.get("method") ?? "");
  if (!(MANUAL_METHODS as readonly string[]).includes(method)) return error("Choose how they paid.");
  const paidOn = String(form.get("paidOn") ?? "");
  const paidAt = /^\d{4}-\d{2}-\d{2}$/.test(paidOn) ? new Date(`${paidOn}T12:00:00+08:00`) : currentTime();
  if (Number.isNaN(paidAt.getTime()) || paidAt.getTime() > currentTime().getTime() + 86_400_000) return error("The payment date can't be in the future.");
  const result = await recordManualPayment({
    clinicId,
    cycle,
    amountPhp: amount,
    method,
    reference: optionalText(form.get("reference"), 80),
    note: optionalText(form.get("note"), 300),
    paidAt,
    recordedBy: admin.email ?? admin.userId,
    emailReceipt: form.get("emailReceipt") === "on",
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin", "layout");
  if (!result.ok) return error(result.message);
  return {
    status: "ok",
    message: `Recorded ${result.payment.receipt_number}. Paid until ${formatManilaDay(result.payment.period_end ?? paidAt)}; the clinic is active.`,
    at: Date.now(),
  };
}

export async function resendReceiptAction(clinicId: string, paymentId: string): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin || admin.mode === "demo") return error("Only VELTY Control Panel staff can send receipts.");
  const payment = await getPayment(paymentId);
  if (!payment || payment.clinic_id !== clinicId || payment.status !== "paid") return error("Payment not found.");
  if (payment.receipt_emailed_at) {
    await createAdminClient().from("subscription_payments").update({ receipt_emailed_at: null }).eq("id", paymentId);
    await createAdminClient().from("billing_email_log").delete().eq("clinic_id", clinicId).eq("kind", "receipt").eq("period_key", paymentId);
  }
  await sendReceipt(paymentId);
  const after = await getPayment(paymentId);
  revalidatePath(`/admin/clinics/${clinicId}`);
  return after?.receipt_emailed_at
    ? { status: "ok", message: "Receipt emailed to the clinic owner.", at: Date.now() }
    : error("The email could not be sent. Check RESEND_API_KEY and BILLING_EMAIL_FROM.");
}

// -----------------------------------------------------------------------------
// 030: payment proofs clinic owners upload at /settings/billing
// -----------------------------------------------------------------------------

export async function approveProofAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Control Panel staff can review payments.");
  if (admin.mode === "demo") return error("Payments can't be reviewed in the demo.");
  const paymentId = String(form.get("paymentId") ?? "");
  const amount = Math.round(Number(form.get("amount")) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return error("Enter the amount received in pesos.");
  const paidOn = String(form.get("paidOn") ?? "");
  const paidAt = /^\d{4}-\d{2}-\d{2}$/.test(paidOn) ? new Date(`${paidOn}T12:00:00+08:00`) : currentTime();
  if (Number.isNaN(paidAt.getTime()) || paidAt.getTime() > currentTime().getTime() + 86_400_000) return error("The payment date can't be in the future.");
  const result = await approveProof({
    paymentId,
    amountPhp: amount,
    paidAt,
    reviewedBy: admin.email ?? admin.userId,
    emailReceipt: form.get("emailReceipt") === "on",
  });
  revalidatePath("/admin", "layout");
  if (!result.ok) return error(result.message);
  return {
    status: "ok",
    message: `Approved: ${result.payment.receipt_number}, paid until ${formatManilaDay(result.payment.period_end ?? paidAt)}.`,
    at: Date.now(),
  };
}

export async function rejectProofAction(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error("Only VELTY Control Panel staff can review payments.");
  if (admin.mode === "demo") return error("Payments can't be reviewed in the demo.");
  const reason = optionalText(form.get("reason"), 200);
  if (!reason) return error("Tell the clinic why (they see this).");
  const result = await rejectProof({
    paymentId: String(form.get("paymentId") ?? ""),
    reason,
    reviewedBy: admin.email ?? admin.userId,
  });
  revalidatePath("/admin", "layout");
  if (!result.ok) return error(result.message);
  return { status: "ok", message: "Marked as not accepted. The clinic owner sees the reason on their Billing page.", at: Date.now() };
}
