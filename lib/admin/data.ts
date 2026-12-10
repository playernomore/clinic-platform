import "server-only";

import type { ClinicRow, ClinicStatus, Json, MemberRole, PlanTier } from "@/types/database";
import {
  DemoRegistryError,
  demoClinicById,
  demoClinicList,
  demoCreateClinic,
  demoInviteMember,
  demoMembers,
  demoUpdateClinic,
  demoUpdateMember,
  serviceDefaults,
} from "@/lib/demo/clinic-registry";
import { demoLogAudit, demoUsedBytes } from "@/lib/demo/staff-store";
import { DemoSmsCreditError, demoAdjustSmsCredits } from "@/lib/demo/sms-ledger-store";
import { demoAddonQuantity } from "@/lib/demo/upgrade-store";
import { PLANS } from "@/lib/plans";
import {
  LIMIT_MESSAGES,
  checkPackageChange,
  memberLimitError,
  ownerGuardError,
  seatCounts,
  type LimitError,
  packageDefaults,
  type PackageChange,
} from "@/lib/settings/limits";
import { extendedTrialEnd, formatTrialDate } from "@/lib/trial";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureClinicRoute, isClinicAddressTaken, type RouteResult } from "@/lib/cloudflare/routes";
import { isStoreSlugUsed } from "@/lib/inventory/data";
import { parseThemeConfig } from "@/lib/theme";
import type { PlatformAdmin } from "./auth";
import { starterTheme } from "./template";

/**
 * Platform admin data layer. Supabase: service-role client, only ever called
 * after requirePlatformAdmin(); every write leaves an admin.* audit row on the
 * clinic. Demo: the in-memory clinic registry.
 */

export type AdminMember = {
  id: string;
  email: string;
  role: MemberRole;
  is_active: boolean;
  invite_pending: boolean;
};

export type AdminClinic = ClinicRow & {
  seats: { owners: number; doctors: number; staff: number };
};

export type AdminResult = { ok: true; message: string; id?: string } | { ok: false; message: string };

function fail(message: string): AdminResult {
  return { ok: false, message };
}

// -----------------------------------------------------------------------------
// Reads
// -----------------------------------------------------------------------------

export async function listClinics(admin: PlatformAdmin, now: Date): Promise<AdminClinic[]> {
  if (admin.mode === "demo") {
    return demoClinicList().map((clinic) => ({
      ...clinic,
      storage_used_bytes: demoUsedBytes(clinic.id, now),
      seats: seatCounts(demoMembers(clinic.id)),
    }));
  }
  const db = createAdminClient();
  const [{ data: clinics, error }, { data: members }] = await Promise.all([
    db.from("clinics").select("*").order("created_at"),
    db.from("clinic_members").select("clinic_id, role, is_active"),
  ]);
  if (error) throw new Error(error.message);
  return (clinics ?? []).map((clinic) => ({
    ...clinic,
    seats: seatCounts((members ?? []).filter((member) => member.clinic_id === clinic.id)),
  }));
}

export async function getClinic(
  admin: PlatformAdmin,
  clinicId: string,
  now: Date,
): Promise<{ clinic: AdminClinic; members: AdminMember[] } | null> {
  if (admin.mode === "demo") {
    const clinic = demoClinicById(clinicId);
    if (!clinic) return null;
    const members = demoMembers(clinicId);
    return {
      clinic: { ...clinic, storage_used_bytes: demoUsedBytes(clinicId, now), seats: seatCounts(members) },
      members: members.map(({ id, email, role, is_active, invite_pending }) => ({ id, email, role, is_active, invite_pending })),
    };
  }
  const db = createAdminClient();
  const { data: clinic } = await db.from("clinics").select("*").eq("id", clinicId).maybeSingle();
  if (!clinic) return null;
  const { data: rows } = await db.from("clinic_members").select("*").eq("clinic_id", clinicId);
  const members = await Promise.all(
    (rows ?? []).map(async (row) => {
      const { data } = await db.auth.admin.getUserById(row.user_id);
      return {
        id: row.id,
        email: data.user?.email ?? "(unknown)",
        role: row.role,
        is_active: row.is_active,
        invite_pending: !data.user?.email_confirmed_at,
      };
    }),
  );
  const order: Record<MemberRole, number> = { owner: 0, doctor: 1, secretary: 2 };
  members.sort((a, b) => order[a.role] - order[b.role] || a.email.localeCompare(b.email));
  return { clinic: { ...clinic, seats: seatCounts(rows ?? []) }, members };
}

// -----------------------------------------------------------------------------
// Writes
// -----------------------------------------------------------------------------

export async function audit(
  admin: PlatformAdmin,
  clinicId: string,
  action: string,
  details: Record<string, Json>,
  now: Date,
) {
  if (admin.mode === "demo") {
    demoLogAudit(clinicId, action, "clinics", clinicId, details, now);
    return;
  }
  const { error } = await createAdminClient()
    .from("audit_logs")
    .insert({ clinic_id: clinicId, actor_id: admin.userId, action, target_table: "clinics", target_id: clinicId, details });
  if (error) console.error("admin audit failed:", action, error.message);
}

export type NewClinicInput = {
  name: string;
  slug: string;
  tier: PlanTier;
  customDomain: string | null;
  ownerEmail: string;
  specialty: string | null;
  city: string | null;
  limits: PackageChange & { drive_sync_enabled: boolean };
};

/** A new clinic row with package defaults. Shared by /admin and the free-trial sign-up (lib/signup). */
export function newClinicRow(
  input: Omit<NewClinicInput, "ownerEmail">,
  status: ClinicStatus = "active",
  trialEndsAt: string | null = null,
) {
  return {
    slug: input.slug,
    name: input.name,
    custom_domain: input.customDomain,
    plan_tier: input.tier,
    max_doctors: input.limits.max_doctors,
    max_staff: input.limits.max_staff,
    storage_quota_bytes: input.limits.storage_quota_bytes,
    drive_sync_enabled: input.limits.drive_sync_enabled,
    sms_addon_enabled: false,
    reports_addon_enabled: false,
    billing_addon_enabled: false,
    billing_vat_registered: false,
    ...serviceDefaults(input.tier),
    theme_config: starterTheme({ tier: input.tier, specialty: input.specialty, city: input.city }),
    status,
    trial_ends_at: trialEndsAt,
  };
}

export async function createClinic(admin: PlatformAdmin, input: NewClinicInput, now: Date): Promise<AdminResult> {
  const row = newClinicRow(input);

  if (admin.mode === "demo") {
    try {
      const clinic = demoCreateClinic(row, input.ownerEmail, now);
      await audit(admin, clinic.id, "admin.clinic_created", { tier: input.tier, owner: input.ownerEmail }, now);
      return { ok: true, id: clinic.id, message: `${clinic.name} created. Owner invite noted for ${input.ownerEmail} (demo: no email is sent).` };
    } catch (error) {
      return fail(registryMessage(error));
    }
  }

  if ((await isClinicAddressTaken(row.slug)) || (await isStoreSlugUsed(row.slug))) return fail(REGISTRY_MESSAGES.slug_taken);
  const db = createAdminClient();
  const { data: clinic, error } = await db.from("clinics").insert(row).select("id").single();
  if (error || !clinic) {
    return fail(error?.code === "23505" ? "That web address or domain is already used by another clinic." : "The clinic could not be created.");
  }
  const route = routeNote(await ensureClinicRoute(row.slug));
  const owner = await inviteUser(input.ownerEmail);
  if (!owner.ok) {
    return { ok: true, id: clinic.id, message: `Clinic created, but the owner invite failed: ${owner.message} Add the owner from the clinic page.${route}` };
  }
  const { error: memberError } = await db
    .from("clinic_members")
    .insert({ clinic_id: clinic.id, user_id: owner.userId, role: "owner" });
  if (memberError) console.error("owner membership failed:", memberError.message);
  await audit(admin, clinic.id, "admin.clinic_created", { tier: input.tier, owner: input.ownerEmail }, now);
  return { ok: true, id: clinic.id, message: `${input.name} created and an invite was emailed to ${input.ownerEmail}.${route}` };
}

/** Extra sentence for an admin message when the clinic's web address could not be switched on. */
function routeNote(result: RouteResult): string {
  if (result.status === "taken") return ` Its web address is already used by ${result.worker}; set a custom domain instead.`;
  if (result.status !== "error") return "";
  return ` Its web address is not switched on yet (${result.message}). Use "Switch on web address" on the clinic page.`;
}

/** Admin retry: add the Cloudflare route <slug>.veltysolutions.com/* -> this Worker. */
export async function switchOnClinicAddress(admin: PlatformAdmin, clinicId: string, now: Date): Promise<AdminResult> {
  const current = await getClinic(admin, clinicId, now);
  if (!current) return fail("Clinic not found.");
  const slug = current.clinic.slug;
  if (admin.mode === "demo") return { ok: true, message: `Demo: ${slug} needs no Cloudflare route.` };
  const result = await ensureClinicRoute(slug);
  switch (result.status) {
    case "created":
      await audit(admin, clinicId, "admin.web_address_on", { pattern: result.pattern }, now);
      return { ok: true, message: `Switched on: ${result.pattern.replace(/\/\*$/, "")}.` };
    case "exists":
      return { ok: true, message: `Already on: ${result.pattern.replace(/\/\*$/, "")}.` };
    case "not_configured":
      return fail("Automatic routes are off: CLOUDFLARE_ROUTES_TOKEN is not set on this site.");
    case "taken":
      return fail(`That address is already used by ${result.worker}. Give this clinic a custom domain instead.`);
    default:
      return fail(`Cloudflare said: ${result.message}`);
  }
}

export async function changePackage(
  admin: PlatformAdmin,
  clinicId: string,
  change: PackageChange & { drive_sync_enabled: boolean },
  now: Date,
): Promise<AdminResult & { blockers?: string[]; warnings?: string[] }> {
  const current = await getClinic(admin, clinicId, now);
  if (!current) return fail("Clinic not found.");
  const theme = parseThemeConfig(current.clinic.theme_config);
  const { blockers, warnings } = checkPackageChange(change, {
    doctors: current.clinic.seats.doctors,
    staff: current.clinic.seats.staff,
    storageUsedBytes: current.clinic.storage_used_bytes,
    websiteBranches: theme.branches.length,
    websiteDoctors: theme.doctors.length,
  });
  if (blockers.length) return { ok: false, message: "This change can't be made yet.", blockers, warnings };

  const patch = {
    plan_tier: change.tier,
    max_doctors: change.max_doctors,
    max_staff: change.max_staff,
    storage_quota_bytes: change.storage_quota_bytes,
    drive_sync_enabled: change.drive_sync_enabled,
  };
  if (admin.mode === "demo") {
    // The database trigger does this in Supabase: package branches + Extra Branch add-ons.
    const max_branches = Math.min(999, PLANS[change.tier].maxBranches + demoAddonQuantity(clinicId, "addon_extra_branch"));
    demoUpdateClinic(clinicId, { ...patch, max_branches });
  } else {
    const { error } = await createAdminClient().from("clinics").update(patch).eq("id", clinicId);
    if (error) return fail("The package could not be saved.");
  }
  await audit(
    admin,
    clinicId,
    "admin.package_changed",
    { from: current.clinic.plan_tier, to: change.tier, max_doctors: change.max_doctors, max_staff: change.max_staff, storage_quota_bytes: change.storage_quota_bytes, drive_sync_enabled: change.drive_sync_enabled },
    now,
  );
  return { ok: true, message: `Package ${change.tier} saved.`, warnings };
}

export async function updateClinicDetails(
  admin: PlatformAdmin,
  clinicId: string,
  patch: { name: string; custom_domain: string | null },
  now: Date,
): Promise<AdminResult> {
  if (admin.mode === "demo") {
    try {
      demoUpdateClinic(clinicId, patch);
    } catch (error) {
      return fail(registryMessage(error));
    }
  } else {
    const { error } = await createAdminClient().from("clinics").update(patch).eq("id", clinicId);
    if (error) return fail(error.code === "23505" ? "That domain is already used by another clinic." : "The details could not be saved.");
  }
  await audit(admin, clinicId, "admin.details_changed", { name: patch.name, custom_domain: patch.custom_domain }, now);
  return { ok: true, message: "Clinic details saved." };
}

export async function setClinicStatus(
  admin: PlatformAdmin,
  clinicId: string,
  status: ClinicStatus,
  now: Date,
): Promise<AdminResult> {
  if (admin.mode === "demo") {
    try {
      demoUpdateClinic(clinicId, { status });
    } catch (error) {
      return fail(registryMessage(error));
    }
  } else {
    const { error } = await createAdminClient().from("clinics").update({ status }).eq("id", clinicId);
    if (error) return fail("The status could not be saved.");
  }
  await audit(admin, clinicId, status === "suspended" ? "admin.clinic_suspended" : "admin.clinic_reactivated", {}, now);
  return {
    ok: true,
    message:
      status === "suspended"
        ? "Clinic suspended: website and online booking are off. Staff can still sign in, run the queue and export records."
        : "Clinic reactivated: website and online booking are back on.",
  };
}

/** 021: a free trial becomes a paid clinic on the chosen package (full package storage, no end date). */
export async function convertTrial(admin: PlatformAdmin, clinicId: string, tier: PlanTier, now: Date): Promise<AdminResult> {
  const current = await getClinic(admin, clinicId, now);
  if (!current) return fail("Clinic not found.");
  if (current.clinic.status !== "trial") return fail("This clinic is not on a free trial.");
  const changed = await changePackage(admin, clinicId, packageDefaults(tier), now);
  if (!changed.ok) return { ok: false, message: [changed.message, ...(changed.blockers ?? [])].join(" ") };
  const patch = { status: "active" as ClinicStatus, trial_ends_at: null };
  if (admin.mode === "demo") {
    demoUpdateClinic(clinicId, patch);
  } else {
    const { error } = await createAdminClient().from("clinics").update(patch).eq("id", clinicId);
    if (error) return fail("The package was saved but the trial could not be closed. Try again.");
  }
  await audit(admin, clinicId, "admin.trial_converted", { tier }, now);
  return { ok: true, message: `Converted to paid Package ${tier} (${PLANS[tier].name}). Website and booking stay on.` };
}

/** 021: more days on a free trial; an ended trial reopens. */
export async function extendTrial(admin: PlatformAdmin, clinicId: string, now: Date): Promise<AdminResult> {
  const current = await getClinic(admin, clinicId, now);
  if (!current) return fail("Clinic not found.");
  if (current.clinic.status !== "trial") return fail("This clinic is not on a free trial.");
  const trial_ends_at = extendedTrialEnd(current.clinic.trial_ends_at, now);
  if (admin.mode === "demo") {
    demoUpdateClinic(clinicId, { trial_ends_at });
  } else {
    const { error } = await createAdminClient().from("clinics").update({ trial_ends_at }).eq("id", clinicId);
    if (error) return fail("The trial could not be extended.");
  }
  await audit(admin, clinicId, "admin.trial_extended", { until: trial_ends_at }, now);
  return { ok: true, message: `Trial extended to ${formatTrialDate(new Date(trial_ends_at))}.` };
}

const SMS_ADJUST_MESSAGES: Record<string, string> = {
  invalid_delta: "Enter a whole number of credits to add or remove (not zero, at most 100,000).",
  note_required: "Add a short note (up to 200 characters) saying why.",
  insufficient_balance: "The clinic does not have that many credits to remove.",
  not_found: "Clinic not found.",
};

/**
 * 019: SMS is prepaid credits, not an on/off add-on. Clinics buy credits with
 * the SMS Top-Up add-on (apply panel); this is the team's manual correction,
 * such as goodwill credits or reversing a mistaken top-up.
 */
export async function adjustSmsCredits(
  admin: PlatformAdmin,
  clinicId: string,
  delta: number,
  note: string,
  now: Date,
): Promise<AdminResult> {
  let balance: number;
  if (admin.mode === "demo") {
    try {
      balance = demoAdjustSmsCredits(clinicId, delta, note, now);
    } catch (error) {
      const code = error instanceof DemoSmsCreditError ? error.message : "";
      return fail(SMS_ADJUST_MESSAGES[code] ?? "The credits could not be saved.");
    }
  } else {
    const { data, error } = await createAdminClient().rpc("adjust_sms_credits", {
      p_clinic_id: clinicId,
      p_delta: delta,
      p_note: note,
    });
    if (error) {
      const code = Object.keys(SMS_ADJUST_MESSAGES).find((key) => error.message.includes(key));
      return fail(code ? SMS_ADJUST_MESSAGES[code] : "The credits could not be saved.");
    }
    balance = data;
  }
  await audit(admin, clinicId, "admin.sms_credits_adjusted", { delta, balance_after: balance }, now);
  return {
    ok: true,
    message: `${delta > 0 ? "Added" : "Removed"} ${Math.abs(delta).toLocaleString("en-PH")} credit${Math.abs(delta) === 1 ? "" : "s"}. Balance: ${balance.toLocaleString("en-PH")}.`,
  };
}

/** Paid Reports add-on (on top of any package). */
export async function setReportsAddon(
  admin: PlatformAdmin,
  clinicId: string,
  enabled: boolean,
  now: Date,
): Promise<AdminResult> {
  if (admin.mode === "demo") {
    try {
      demoUpdateClinic(clinicId, { reports_addon_enabled: enabled });
    } catch (error) {
      return fail(registryMessage(error));
    }
  } else {
    const { error } = await createAdminClient().from("clinics").update({ reports_addon_enabled: enabled }).eq("id", clinicId);
    if (error) return fail("The Reports add-on could not be saved.");
  }
  await audit(admin, clinicId, "admin.reports_addon_changed", { enabled }, now);
  return {
    ok: true,
    message: enabled ? "Reports add-on on: owners and doctors can open Reports." : "Reports add-on off.",
  };
}

/** Paid Billing add-on (on top of any package). */
export async function setBillingAddon(
  admin: PlatformAdmin,
  clinicId: string,
  enabled: boolean,
  now: Date,
): Promise<AdminResult> {
  if (admin.mode === "demo") {
    try {
      demoUpdateClinic(clinicId, { billing_addon_enabled: enabled });
    } catch (error) {
      return fail(registryMessage(error));
    }
  } else {
    const { error } = await createAdminClient().from("clinics").update({ billing_addon_enabled: enabled }).eq("id", clinicId);
    if (error) return fail("The Billing add-on could not be saved.");
  }
  await audit(admin, clinicId, "admin.billing_addon_changed", { enabled }, now);
  return {
    ok: true,
    message: enabled ? "Billing add-on on: staff can bill visits and track HMO claims." : "Billing add-on off.",
  };
}

export async function adminInviteMember(
  admin: PlatformAdmin,
  clinicId: string,
  email: string,
  role: MemberRole,
  now: Date,
): Promise<AdminResult> {
  if (admin.mode === "demo") {
    try {
      demoInviteMember(clinicId, email, role);
    } catch (error) {
      return fail(registryMessage(error));
    }
    await audit(admin, clinicId, "admin.member_invited", { email, role }, now);
    return { ok: true, message: `${email} added as ${role} (demo: no email is sent).` };
  }
  const current = await getClinic(admin, clinicId, now);
  if (!current) return fail("Clinic not found.");
  if (current.members.some((member) => member.email === email)) return fail("That person is already on this clinic's staff.");
  const limit = memberLimitError(current.members, { role, is_active: true }, current.clinic, null);
  if (limit) return fail(LIMIT_MESSAGES[limit]);
  const user = await inviteUser(email);
  if (!user.ok) return fail(user.message);
  const { error } = await createAdminClient().from("clinic_members").insert({ clinic_id: clinicId, user_id: user.userId, role });
  if (error) return fail(dbLimitMessage(error.message) ?? "The member could not be added.");
  await audit(admin, clinicId, "admin.member_invited", { email, role }, now);
  return { ok: true, message: `Invite sent to ${email}.` };
}

export async function adminSetMemberActive(
  admin: PlatformAdmin,
  clinicId: string,
  memberId: string,
  active: boolean,
  now: Date,
): Promise<AdminResult> {
  if (admin.mode === "demo") {
    try {
      demoUpdateMember(clinicId, memberId, { is_active: active });
    } catch (error) {
      return fail(registryMessage(error));
    }
  } else {
    const current = await getClinic(admin, clinicId, now);
    const member = current?.members.find((item) => item.id === memberId);
    if (!current || !member) return fail("Member not found.");
    const next = { ...member, is_active: active };
    const problem = ownerGuardError(current.members, member, next) ?? memberLimitError(current.members, next, current.clinic, member.id);
    if (problem) return fail(LIMIT_MESSAGES[problem]);
    const { error } = await createAdminClient()
      .from("clinic_members")
      .update({ is_active: active })
      .eq("id", memberId)
      .eq("clinic_id", clinicId);
    if (error) return fail(dbLimitMessage(error.message) ?? "The member could not be updated.");
  }
  await audit(admin, clinicId, active ? "admin.member_reactivated" : "admin.member_deactivated", { member: memberId }, now);
  return { ok: true, message: active ? "Member reactivated." : "Member deactivated." };
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

/** Invite by email, or reuse the existing account with that email. */
export async function inviteUser(email: string): Promise<{ ok: true; userId: string } | { ok: false; message: string }> {
  const db = createAdminClient();
  // New staff choose their password on "Set a new password" (/auth/confirm handles the link).
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  const redirectTo = siteUrl ? `${siteUrl}/auth/confirm?next=${encodeURIComponent("/login/new-password")}` : undefined;
  const { data, error } = await db.auth.admin.inviteUserByEmail(email, redirectTo ? { redirectTo } : undefined);
  if (data?.user) return { ok: true, userId: data.user.id };
  // Already registered: find the account instead of inviting again.
  for (let page = 1; page <= 20; page++) {
    const { data: list } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    const found = list?.users.find((user) => user.email?.toLowerCase() === email);
    if (found) return { ok: true, userId: found.id };
    if (!list || list.users.length < 1000) break;
  }
  return { ok: false, message: error?.message ?? "The invite could not be sent." };
}

export function dbLimitMessage(message: string): string | null {
  if (message.includes("last_owner")) return LIMIT_MESSAGES.last_owner;
  if (message.includes("Plan limit reached") && message.includes("doctor")) return LIMIT_MESSAGES.doctor_limit;
  if (message.includes("Plan limit reached")) return LIMIT_MESSAGES.staff_limit;
  return null;
}

const REGISTRY_MESSAGES: Record<string, string> = {
  slug_taken: "That web address is already used by another clinic.",
  domain_taken: "That domain is already used by another clinic.",
  already_member: "That person is already on this clinic's staff.",
  not_found: "Not found.",
};

export function registryMessage(error: unknown): string {
  const code = error instanceof DemoRegistryError ? error.message : "unknown";
  return LIMIT_MESSAGES[code as LimitError] ?? REGISTRY_MESSAGES[code] ?? "Something went wrong. Please try again.";
}
