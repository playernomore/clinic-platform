import type { ClinicRow, ClinicStatus, Json, MemberRole, PlanTier, PublicClinic } from "@/types/database";
import { DEMO_TENANTS } from "@/lib/demo-tenants";
import { PLANS } from "@/lib/plans";
import { DEMO_STAFF_USER_ID } from "@/lib/staff/session";
import { memberLimitError, ownerGuardError, type MemberLike } from "@/lib/settings/limits";

/**
 * DEMO MODE ONLY (no Supabase configured): an editable, in-memory copy of the
 * clinics table and each clinic's roster. Starts from the three built-in demo
 * tenants. The public sites, the staff app and the platform admin panel all
 * read it, so an edit in settings shows on the website at once.
 *
 * Lives on globalThis so route handlers, server actions and proxy.ts share it
 * within one server instance. Changes are lost on restart, and on a
 * multi-instance host each instance has its own copy: fine for a sales demo,
 * never for real clinics. All people are fictional.
 */

export type RegistryClinic = Omit<ClinicRow, "storage_used_bytes">;

export type DemoMember = MemberLike & {
  id: string;
  clinic_id: string;
  user_id: string;
  email: string;
  invite_pending: boolean;
  /** 014/015: doctor credentials printed on Rx, lab requests and certificates. */
  display_name?: string | null;
  prc_number?: string | null;
  ptr_number?: string | null;
  s2_number?: string | null;
  specialty?: string | null;
  signature_path?: string | null;
};

export type DemoMemberProfile = Pick<
  DemoMember,
  "display_name" | "prc_number" | "ptr_number" | "s2_number" | "specialty" | "signature_path"
>;

/** 015: credentials and signature for one member (demo twin of update_doctor_profile()). */
export function demoSetMemberProfile(clinicId: string, memberId: string, patch: DemoMemberProfile): DemoMember {
  const reg = registry();
  const roster = reg.members.get(clinicId) ?? [];
  const current = roster.find((member) => member.id === memberId);
  if (!current) throw new DemoRegistryError("not_found");
  const next = { ...current, ...patch };
  reg.members.set(
    clinicId,
    roster.map((member) => (member.id === memberId ? next : member)),
  );
  return next;
}

export type DemoImage = { bytes: Uint8Array; mime: string; clinicId: string; createdAt: number };

type Registry = {
  clinics: Map<string, RegistryClinic>;
  members: Map<string, DemoMember[]>;
  images: Map<string, DemoImage>;
  pendingImages: Map<string, { clinicId: string; mime: string; size: number; expires: number }>;
};

export class DemoRegistryError extends Error {}

const GLOBAL_KEY = "__clinicSuiteDemoRegistry";
const globalRegistry = globalThis as unknown as Record<string, Registry | undefined>;

/** Fictional rosters for the three demo clinics (besides the sales login). */
const SEED_ROSTER: Record<PlanTier, [email: string, role: MemberRole][]> = {
  A: [
    ["owner-a@demo.clinic.test", "owner"],
    ["frontdesk-a@demo.clinic.test", "secretary"],
  ],
  B: [
    ["owner-b@demo.clinic.test", "owner"],
    ["dr.reyes@demo.clinic.test", "doctor"],
    ["dra.cruz@demo.clinic.test", "doctor"],
    ["dr.lim@demo.clinic.test", "doctor"],
    ["frontdesk-kapitolyo@demo.clinic.test", "secretary"],
    ["frontdesk-ortigas@demo.clinic.test", "secretary"],
  ],
  C: [
    ["owner-c@demo.clinic.test", "owner"],
    ["dr.garcia@demo.clinic.test", "doctor"],
    ["dra.mendoza@demo.clinic.test", "doctor"],
    ["dr.bautista@demo.clinic.test", "doctor"],
    ["dra.tan@demo.clinic.test", "doctor"],
    ["frontdesk-makati@demo.clinic.test", "secretary"],
    ["frontdesk-alabang@demo.clinic.test", "secretary"],
    ["frontdesk-pampanga@demo.clinic.test", "secretary"],
  ],
};

/** 014 fields a new clinic starts with (matches the column defaults and max_branches trigger). */
export function serviceDefaults(tier: PlanTier) {
  return {
    has_dispensary: false,
    has_custom_templates: false,
    has_audit_logs: false,
    has_staff_chat: false,
    has_online_payments: false,
    sms_credits_balance: 0,
    max_branches: PLANS[tier].maxBranches,
    rx_logo_path: null,
    clinic_address: null,
    clinic_phone: null,
  };
}

export const DEMO_STARTING_SMS_CREDITS = 500;

export const DEMO_SALES_EMAIL = "sales@demo.clinic.test";

function memberId(): string {
  return crypto.randomUUID();
}

function seed(): Registry {
  const clinics = new Map<string, RegistryClinic>();
  const members = new Map<string, DemoMember[]>();
  for (const tenant of DEMO_TENANTS) {
    clinics.set(tenant.id, {
      ...tenant,
      paid_until: null,
      billing_cycle: null,
      // 006: SMS add-on on the Package C demo only (matches seed.sql).
      sms_addon_enabled: tenant.plan_tier === "C",
      // 008/009: add-ons are paid on every package; the Package C demo has them all (matches seed.sql).
      reports_addon_enabled: tenant.plan_tier === "C",
      billing_addon_enabled: tenant.plan_tier === "C",
      billing_vat_registered: false,
      ...serviceDefaults(tenant.plan_tier),
      // 019: the Package C demo starts with 500 prepaid SMS credits (matches seed.sql).
      sms_credits_balance: tenant.plan_tier === "C" ? DEMO_STARTING_SMS_CREDITS : 0,
      // 027: Growth includes 1 branch; the Growth demo has two, as if it pays for an Extra Branch (matches seed.sql).
      ...(tenant.plan_tier === "B" ? { max_branches: 2 } : {}),
      created_at: "2026-08-01T00:00:00.000Z",
    });
    const roster: DemoMember[] = [
      {
        id: memberId(),
        clinic_id: tenant.id,
        user_id: DEMO_STAFF_USER_ID,
        email: DEMO_SALES_EMAIL,
        role: "owner",
        is_active: true,
        invite_pending: false,
      },
      ...SEED_ROSTER[tenant.plan_tier].map(([email, role]) => ({
        id: memberId(),
        clinic_id: tenant.id,
        user_id: crypto.randomUUID(),
        email,
        role,
        is_active: true,
        invite_pending: false,
      })),
    ];
    members.set(tenant.id, roster);
  }
  return { clinics, members, images: new Map(), pendingImages: new Map() };
}

function registry(): Registry {
  let current = globalRegistry[GLOBAL_KEY];
  if (!current) {
    current = seed();
    globalRegistry[GLOBAL_KEY] = current;
  }
  return current;
}

function toPublic(clinic: RegistryClinic): PublicClinic {
  return {
    id: clinic.id,
    slug: clinic.slug,
    custom_domain: clinic.custom_domain,
    name: clinic.name,
    plan_tier: clinic.plan_tier,
    max_doctors: clinic.max_doctors,
    max_staff: clinic.max_staff,
    storage_quota_bytes: clinic.storage_quota_bytes,
    drive_sync_enabled: clinic.drive_sync_enabled,
    theme_config: clinic.theme_config,
    status: clinic.status,
    trial_ends_at: clinic.trial_ends_at,
  };
}

// -----------------------------------------------------------------------------
// Clinics
// -----------------------------------------------------------------------------

export function demoClinicList(): RegistryClinic[] {
  return [...registry().clinics.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function demoClinicById(id: string): RegistryClinic | null {
  return registry().clinics.get(id) ?? null;
}

export function demoClinicBySlug(slug: string): RegistryClinic | null {
  return demoClinicList().find((clinic) => clinic.slug === slug) ?? null;
}

export function demoPublicClinic(args: { slug?: string; domain?: string }): PublicClinic | null {
  const clinic = demoClinicList().find((item) =>
    args.slug ? item.slug === args.slug : !!args.domain && item.custom_domain === args.domain,
  );
  return clinic ? toPublic(clinic) : null;
}

export type DemoClinicInput = Omit<RegistryClinic, "id" | "created_at" | "paid_until" | "billing_cycle">;

export function demoCreateClinic(input: DemoClinicInput, ownerEmail: string, now: Date): RegistryClinic {
  const reg = registry();
  assertUnique(input.slug, input.custom_domain, null);
  const clinic: RegistryClinic = { paid_until: null, billing_cycle: null, ...input, id: crypto.randomUUID(), created_at: now.toISOString() };
  reg.clinics.set(clinic.id, clinic);
  const roster: DemoMember[] = [
    {
      id: memberId(),
      clinic_id: clinic.id,
      user_id: crypto.randomUUID(),
      email: ownerEmail,
      role: "owner",
      is_active: true,
      invite_pending: true,
    },
  ];
  // The sales login can open every demo clinic, like the seed's sales account.
  if (ownerEmail !== DEMO_SALES_EMAIL) {
    roster.push({
      id: memberId(),
      clinic_id: clinic.id,
      user_id: DEMO_STAFF_USER_ID,
      email: DEMO_SALES_EMAIL,
      role: "owner",
      is_active: true,
      invite_pending: false,
    });
  }
  reg.members.set(clinic.id, roster);
  return clinic;
}

export type DemoClinicPatch = Partial<
  Pick<
    RegistryClinic,
    | "name"
    | "custom_domain"
    | "plan_tier"
    | "max_doctors"
    | "max_staff"
    | "storage_quota_bytes"
    | "drive_sync_enabled"
    | "sms_addon_enabled"
    | "reports_addon_enabled"
    | "billing_addon_enabled"
    | "billing_vat_registered"
    | "has_dispensary"
    | "has_custom_templates"
    | "has_audit_logs"
    | "has_staff_chat"
    | "has_online_payments"
    | "sms_credits_balance"
    | "max_branches"
    | "rx_logo_path"
    | "clinic_address"
    | "clinic_phone"
    | "status"
    | "trial_ends_at"
    | "theme_config"
  >
>;

export function demoUpdateClinic(id: string, patch: DemoClinicPatch): RegistryClinic {
  const reg = registry();
  const clinic = reg.clinics.get(id);
  if (!clinic) throw new DemoRegistryError("not_found");
  if (patch.custom_domain !== undefined) assertUnique(null, patch.custom_domain, id);
  const next = { ...clinic, ...patch };
  reg.clinics.set(id, next);
  return next;
}

export function demoSetTheme(id: string, theme: Json): RegistryClinic {
  return demoUpdateClinic(id, { theme_config: theme });
}

export function demoSetStatus(id: string, status: ClinicStatus): RegistryClinic {
  return demoUpdateClinic(id, { status });
}

function assertUnique(slug: string | null, domain: string | null, selfId: string | null) {
  for (const clinic of registry().clinics.values()) {
    if (clinic.id === selfId) continue;
    if (slug && clinic.slug === slug) throw new DemoRegistryError("slug_taken");
    if (domain && clinic.custom_domain === domain) throw new DemoRegistryError("domain_taken");
  }
}

// -----------------------------------------------------------------------------
// Members
// -----------------------------------------------------------------------------

export function demoMembers(clinicId: string): DemoMember[] {
  return [...(registry().members.get(clinicId) ?? [])];
}

export function demoInviteMember(clinicId: string, email: string, role: MemberRole): DemoMember {
  const reg = registry();
  const clinic = reg.clinics.get(clinicId);
  if (!clinic) throw new DemoRegistryError("not_found");
  const roster = reg.members.get(clinicId) ?? [];
  if (roster.some((member) => member.email === email)) throw new DemoRegistryError("already_member");
  const limit = memberLimitError(roster, { role, is_active: true }, clinic, null);
  if (limit) throw new DemoRegistryError(limit);
  const member: DemoMember = {
    id: memberId(),
    clinic_id: clinicId,
    user_id: crypto.randomUUID(),
    email,
    role,
    is_active: true,
    invite_pending: true,
  };
  reg.members.set(clinicId, [...roster, member]);
  return member;
}

export function demoUpdateMember(
  clinicId: string,
  memberId: string,
  patch: { role?: MemberRole; is_active?: boolean },
): DemoMember {
  const reg = registry();
  const clinic = reg.clinics.get(clinicId);
  const roster = reg.members.get(clinicId) ?? [];
  const current = roster.find((member) => member.id === memberId);
  if (!clinic || !current) throw new DemoRegistryError("not_found");
  const next = { ...current, ...patch };
  const guard = ownerGuardError(roster, current, next);
  if (guard) throw new DemoRegistryError(guard);
  const limit = memberLimitError(roster, next, clinic, current.id);
  if (limit) throw new DemoRegistryError(limit);
  reg.members.set(
    clinicId,
    roster.map((member) => (member.id === memberId ? next : member)),
  );
  return next;
}

// -----------------------------------------------------------------------------
// Website images (stand-in for the clinic-public bucket)
// -----------------------------------------------------------------------------

const UPLOAD_TICKET_MS = 10 * 60 * 1000;

export function demoCreateImageUpload(clinicId: string, mime: string, size: number, now: Date): string {
  const key = crypto.randomUUID();
  registry().pendingImages.set(key, { clinicId, mime, size, expires: now.getTime() + UPLOAD_TICKET_MS });
  return key;
}

export function demoReceiveImage(key: string, bytes: Uint8Array, mime: string, now: Date): string | null {
  const reg = registry();
  const ticket = reg.pendingImages.get(key);
  if (!ticket || ticket.expires < now.getTime()) return "expired";
  if (ticket.mime !== mime || bytes.byteLength !== ticket.size) return "mismatch";
  reg.pendingImages.delete(key);
  reg.images.set(key, { bytes, mime, clinicId: ticket.clinicId, createdAt: now.getTime() });
  return null;
}

export function demoReadImage(key: string): DemoImage | null {
  return registry().images.get(key) ?? null;
}

/** Bytes of website images a clinic holds (counted in its storage use, like the 013 trigger). */
export function demoImageBytes(clinicId: string): number {
  let total = 0;
  for (const image of registry().images.values()) if (image.clinicId === clinicId) total += image.bytes.byteLength;
  return total;
}

/** A clinic's website images: key + upload time. */
export function demoListImages(clinicId: string): { key: string; createdAt: number }[] {
  return [...registry().images.entries()]
    .filter(([, image]) => image.clinicId === clinicId)
    .map(([key, image]) => ({ key, createdAt: image.createdAt }));
}

/** Deletes website images, only those that belong to the clinic. */
export function demoDeleteImages(clinicId: string, keys: string[]): number {
  const images = registry().images;
  let removed = 0;
  for (const key of keys) {
    if (images.get(key)?.clinicId === clinicId) {
      images.delete(key);
      removed++;
    }
  }
  return removed;
}
