import type { MemberRole, PlanTier } from "@/types/database";
import { PLANS, formatLimit } from "@/lib/plans";

/**
 * Package limit rules shared by the demo store, the server actions and the
 * UI. The database enforces the same rules (enforce_member_limits,
 * protect_last_owner, update_clinic_site) so they hold for direct API calls.
 */

export type MemberLike = { id?: string; role: MemberRole; is_active: boolean };
export type SeatLimits = { max_doctors: number; max_staff: number };

export type LimitError = "doctor_limit" | "staff_limit" | "last_owner";

export function seatCounts(members: MemberLike[]) {
  const active = members.filter((member) => member.is_active);
  return {
    owners: active.filter((member) => member.role === "owner").length,
    doctors: active.filter((member) => member.role === "doctor").length,
    staff: active.filter((member) => member.role === "secretary").length,
  };
}

/** Would `next` (new, or replacing member `selfId`) push the roster past the package seats? Owners never count. */
export function memberLimitError(
  roster: MemberLike[],
  next: MemberLike,
  limits: SeatLimits,
  selfId: string | null,
): LimitError | null {
  if (!next.is_active || next.role === "owner") return null;
  const others = roster.filter((member) => member.is_active && member.role === next.role && member.id !== selfId);
  if (next.role === "doctor" && others.length >= limits.max_doctors) return "doctor_limit";
  if (next.role === "secretary" && others.length >= limits.max_staff) return "staff_limit";
  return null;
}

/** A clinic must keep at least one active owner. */
export function ownerGuardError(roster: MemberLike[], current: MemberLike, next: MemberLike): LimitError | null {
  const losingOwner = current.role === "owner" && current.is_active && (next.role !== "owner" || !next.is_active);
  if (!losingOwner) return null;
  const otherOwners = roster.filter(
    (member) => member.id !== current.id && member.role === "owner" && member.is_active,
  ).length;
  return otherOwners ? null : "last_owner";
}

export const LIMIT_MESSAGES: Record<LimitError, string> = {
  doctor_limit: "All doctor seats in your plan are in use. Deactivate a doctor, add a seat in Add-ons, or upgrade in Subscription.",
  staff_limit: "All staff seats in your plan are in use. Deactivate a staff member or upgrade in Subscription.",
  last_owner: "A clinic needs at least one active owner. Make someone else owner first.",
};

export type PackageChange = {
  tier: PlanTier;
  max_doctors: number;
  max_staff: number;
  storage_quota_bytes: number;
};

export type UsageSnapshot = {
  doctors: number;
  staff: number;
  storageUsedBytes: number;
  websiteBranches: number;
  websiteDoctors: number;
};

/**
 * Problems that block a package change (seats and storage) and warnings that
 * don't (website content beyond the new package, which is hidden, not deleted).
 */
export function checkPackageChange(change: PackageChange, usage: UsageSnapshot) {
  const blockers: string[] = [];
  const warnings: string[] = [];
  if (usage.doctors > change.max_doctors) {
    blockers.push(
      `${usage.doctors} active doctors, but the new limit is ${formatLimit(change.max_doctors)}. Deactivate ${usage.doctors - change.max_doctors} first.`,
    );
  }
  if (usage.staff > change.max_staff) {
    blockers.push(
      `${usage.staff} active staff, but the new limit is ${formatLimit(change.max_staff)}. Deactivate ${usage.staff - change.max_staff} first.`,
    );
  }
  if (usage.storageUsedBytes > change.storage_quota_bytes) {
    blockers.push("Storage in use is above the new quota. Raise the quota or have the clinic export and remove files first.");
  }
  const maxBranches = PLANS[change.tier].maxBranches;
  if (usage.websiteBranches > maxBranches) {
    warnings.push(
      `The website lists ${usage.websiteBranches} branches; Package ${change.tier} shows ${maxBranches}. The clinic must remove the extra before saving site edits.`,
    );
  }
  if (usage.websiteDoctors > change.max_doctors) {
    warnings.push(
      `The website lists ${usage.websiteDoctors} doctors, above the new doctor limit. The clinic must trim the list before saving site edits.`,
    );
  }
  return { blockers, warnings };
}

/** Package defaults for a tier, as stored on clinics. */
export function packageDefaults(tier: PlanTier): PackageChange & { drive_sync_enabled: boolean } {
  const plan = PLANS[tier];
  return {
    tier,
    max_doctors: plan.maxDoctors,
    max_staff: plan.maxStaff,
    storage_quota_bytes: plan.storageQuotaBytes,
    drive_sync_enabled: plan.driveSync !== "none",
  };
}
