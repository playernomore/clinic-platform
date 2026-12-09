import type { Json, PlanTier } from "@/types/database";
import { PLANS } from "@/lib/plans";
import { hasPage } from "@/lib/site-pages";
import { isAllowedImageUrl, slugify, type ClinicTheme, type ScheduleWindow } from "@/lib/theme";

/**
 * The website editor's draft and its server-side check. The client sends a
 * SiteDraft; normalizeSiteDraft() trims, caps and validates it against the
 * clinic's package and returns the theme_config to store, or the first
 * problem in plain words.
 */

export type SiteDraft = {
  logoUrl: string;
  specialty: string;
  tagline: string;
  about: string;
  primaryColor: string;
  accentColor: string;
  city: string;
  phone: string;
  email: string;
  address: string;
  schedule: ScheduleWindow[];
  slotMinutes: number;
  /** Online booking limits (010). Daily caps are text inputs: "" = no limit. */
  slotCapacity: number;
  maxDailyPerDoctor: string;
  maxDailyPerBranch: string;
  /** 012: "off", or hours before the visit when patient changes close. */
  manageCutoff: string;
  selfWalkIns?: boolean;
  smsLanguage?: "en" | "taglish";
  hmos: string[];
  services: { name: string; description: string }[];
  gallery: { caption: string; url: string }[];
  doctors: { id: string; name: string; title: string; bio: string; branches: string[]; maxDaily: string }[];
  branches: { id: string; name: string; address: string; phone: string; schedule: ScheduleWindow[] }[];
};

export const SLOT_OPTIONS = [15, 20, 30, 45, 60];
export const SLOT_CAPACITY_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
/** Hours before the visit when the patient's cancel/reschedule link stops working. */
export const MANAGE_CUTOFF_OPTIONS = [0, 1, 2, 3, 6, 12, 24, 48];

/** "" or blank = no limit; otherwise a whole number 1-500. */
function dailyLimit(value: unknown, label: string): number | null {
  const raw = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!raw) return null;
  if (!/^\d{1,4}$/.test(raw) || Number(raw) < 1 || Number(raw) > 500) {
    throw new DraftError(`${label}: enter a whole number from 1 to 500, or leave it blank for no limit.`);
  }
  return Number(raw);
}
export const MAX_SERVICES = 20;
export const MAX_HMOS = 30;

/** What each package can edit on its website. */
export function siteFeatures(tier: PlanTier, maxDoctors: number, maxBranches: number = PLANS[tier].maxBranches) {
  return {
    gallery: hasPage(tier, "gallery"),
    maxGallery: hasPage(tier, "gallery") ? PLANS[tier].maxGalleryPhotos : 0,
    branchPages: hasPage(tier, "branches"),
    // clinics.max_branches: the package's branches plus any Extra Branch add-ons.
    maxBranches: Math.max(maxBranches, 1),
    maxDoctors: Math.min(maxDoctors, 50),
  };
}

export function draftFromTheme(theme: ClinicTheme): SiteDraft {
  return {
    logoUrl: theme.logoUrl ?? "",
    specialty: theme.specialty ?? "",
    tagline: theme.tagline ?? "",
    about: theme.about ?? "",
    primaryColor: theme.primaryColor,
    accentColor: theme.accentColor,
    city: theme.city ?? "",
    phone: theme.phone ?? "",
    email: theme.email ?? "",
    address: theme.address ?? "",
    schedule: theme.schedule,
    slotMinutes: theme.slotMinutes,
    slotCapacity: theme.slotCapacity,
    maxDailyPerDoctor: theme.maxDailyPerDoctor ? String(theme.maxDailyPerDoctor) : "",
    maxDailyPerBranch: theme.maxDailyPerBranch ? String(theme.maxDailyPerBranch) : "",
    manageCutoff: theme.patientChanges ? String(theme.manageCutoffHours) : "off",
    selfWalkIns: theme.selfWalkIns,
    smsLanguage: theme.smsLanguage,
    hmos: theme.hmos,
    services: theme.services,
    gallery: theme.gallery.map((item) => ({ caption: item.caption, url: item.url ?? "" })),
    doctors: theme.doctors.map((doctor) => ({ ...doctor, bio: doctor.bio ?? "", maxDaily: doctor.maxDaily ? String(doctor.maxDaily) : "" })),
    branches: theme.branches.map((branch) => ({ ...branch, phone: branch.phone ?? "" })),
  };
}

type Result = { ok: true; theme: Json } | { ok: false; error: string };

const HEX = /^#[0-9a-f]{6}$/i;
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i;

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/[ \t]+/g, " ");
  return trimmed ? trimmed.slice(0, max) : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

class DraftError extends Error {}

function schedule(value: unknown, label: string): ScheduleWindow[] {
  const windows = list(value).map((raw) => {
    const row = record(raw);
    const day = Number(row.day);
    const open = String(row.open ?? "");
    const close = String(row.close ?? "");
    if (!Number.isInteger(day) || day < 0 || day > 6 || !HH_MM.test(open) || !HH_MM.test(close)) {
      throw new DraftError(`${label}: each opening time needs a day and valid hours.`);
    }
    if (open >= close) throw new DraftError(`${label}: closing time must be after opening time.`);
    return { day, open, close };
  });
  if (windows.length > 21) throw new DraftError(`${label}: too many opening windows.`);
  const sorted = [...windows].sort((a, b) => a.day - b.day || a.open.localeCompare(b.open));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].day === sorted[i - 1].day && sorted[i].open < sorted[i - 1].close) {
      throw new DraftError(`${label}: opening times on the same day overlap.`);
    }
  }
  return sorted;
}

function uniqueId(base: string, used: Set<string>): string {
  let id = slugify(base) || "item";
  for (let n = 2; used.has(id); n++) id = `${slugify(base) || "item"}-${n}`;
  used.add(id);
  return id;
}

export function normalizeSiteDraft(raw: unknown, tier: PlanTier, maxDoctors: number, maxBranches?: number): Result {
  try {
    const draft = record(raw);
    const features = siteFeatures(tier, maxDoctors, maxBranches);

    const primaryColor = String(draft.primaryColor ?? "");
    const accentColor = String(draft.accentColor ?? "");
    if (!HEX.test(primaryColor) || !HEX.test(accentColor)) throw new DraftError("Brand colors must be hex colors like #0f766e.");

    const logoUrl = text(draft.logoUrl, 500);
    if (logoUrl && !isAllowedImageUrl(logoUrl)) throw new DraftError("Upload the logo again: the image link is not valid.");

    const email = text(draft.email, 254);
    if (email && !EMAIL.test(email)) throw new DraftError("Enter a valid clinic email, or leave it blank.");

    const slotMinutes = Number(draft.slotMinutes);
    if (!SLOT_OPTIONS.includes(slotMinutes)) throw new DraftError("Pick an appointment length.");

    const slotCapacity = Number(draft.slotCapacity ?? 1);
    if (!SLOT_CAPACITY_OPTIONS.includes(slotCapacity)) throw new DraftError("Pick how many patients each doctor sees per time slot (1 to 10).");
    const maxDailyPerDoctor = dailyLimit(draft.maxDailyPerDoctor, "Online bookings per doctor per day");
    const maxDailyPerBranch = dailyLimit(draft.maxDailyPerBranch, "Online bookings per branch per day");
    const manageCutoff = String(draft.manageCutoff ?? "2");
    const patientChanges = manageCutoff !== "off";
    const manageCutoffHours = patientChanges ? Number(manageCutoff) : 2;
    if (!MANAGE_CUTOFF_OPTIONS.includes(manageCutoffHours)) throw new DraftError("Pick when patients can still cancel or reschedule online.");

    const clinicSchedule = schedule(draft.schedule, "Clinic hours");
    if (!clinicSchedule.length) throw new DraftError("Clinic hours: add at least one opening time so patients can book.");

    const hmos = [...new Set(list(draft.hmos).map((item) => text(item, 60)).filter((item): item is string => !!item))];
    if (hmos.length > MAX_HMOS) throw new DraftError(`Up to ${MAX_HMOS} HMOs.`);

    const services = list(draft.services)
      .map((raw) => record(raw))
      .map((row) => ({ name: text(row.name, 80), description: text(row.description, 300) ?? "" }))
      .filter((row): row is { name: string; description: string } => !!row.name);
    if (services.length > MAX_SERVICES) throw new DraftError(`Up to ${MAX_SERVICES} services.`);

    const branchIds = new Set<string>();
    const branches = list(draft.branches).map((raw) => {
      const row = record(raw);
      const name = text(row.name, 80);
      if (!name) throw new DraftError("Each branch needs a name.");
      const existing = text(row.id, 60);
      const id = existing && !branchIds.has(existing) ? (branchIds.add(existing), existing) : uniqueId(name, branchIds);
      return {
        id,
        name,
        address: text(row.address, 200) ?? "",
        phone: text(row.phone, 40),
        schedule: schedule(row.schedule, `${name} hours`),
      };
    });
    if (!branches.length) throw new DraftError("Add at least one branch (your clinic's location).");
    if (branches.length > features.maxBranches) {
      throw new DraftError(`Package ${tier} includes ${features.maxBranches} branch${features.maxBranches === 1 ? "" : "es"}. Remove the extra, or add an Extra Branch in Add-ons.`);
    }

    const doctorIds = new Set<string>();
    const doctors = list(draft.doctors).map((raw) => {
      const row = record(raw);
      const name = text(row.name, 80);
      if (!name) throw new DraftError("Each doctor needs a name.");
      const existing = text(row.id, 60);
      const id = existing && !doctorIds.has(existing) ? (doctorIds.add(existing), existing) : uniqueId(name, doctorIds);
      return {
        id,
        name,
        title: text(row.title, 80) ?? "",
        bio: text(row.bio, 600),
        branches: list(row.branches).filter((item): item is string => typeof item === "string" && branchIds.has(item)),
        ...(() => {
          const maxDaily = dailyLimit(row.maxDaily, `${name}: online bookings per day`);
          return maxDaily ? { maxDaily } : {};
        })(),
      };
    });
    if (doctors.length > features.maxDoctors) {
      throw new DraftError(`Package ${tier} includes ${features.maxDoctors} doctor${features.maxDoctors === 1 ? "" : "s"} on the website.`);
    }

    const gallery = features.gallery
      ? list(draft.gallery).flatMap((raw) => {
          const row = record(raw);
          const caption = text(row.caption, 80);
          const url = text(row.url, 500);
          if (url && !isAllowedImageUrl(url)) throw new DraftError("Upload that gallery photo again: the image link is not valid.");
          // A row with neither a photo nor a caption is an empty slot: drop it.
          if (!url && !caption) return [];
          return [{ ...(caption ? { caption } : {}), ...(url ? { url } : {}) }];
        })
      : [];
    if (gallery.length > features.maxGallery) {
      throw new DraftError(`Package ${tier} includes up to ${features.maxGallery} gallery photos. Remove ${gallery.length - features.maxGallery} before saving.`);
    }

    const theme: Json = {
      ...(logoUrl ? { logoUrl } : {}),
      specialty: text(draft.specialty, 80),
      tagline: text(draft.tagline, 160),
      about: text(draft.about, 1500),
      primaryColor,
      accentColor,
      city: text(draft.city, 80),
      phone: text(draft.phone, 40),
      email,
      address: text(draft.address, 200),
      schedule: clinicSchedule,
      slotMinutes,
      slotCapacity,
      maxDailyPerDoctor,
      maxDailyPerBranch,
      patientChanges,
      manageCutoffHours,
      selfWalkIns: draft.selfWalkIns !== false,
      smsLanguage: draft.smsLanguage === "taglish" ? "taglish" : "en",
      hmos,
      services,
      gallery,
      doctors,
      branches,
    };
    return { ok: true, theme };
  } catch (error) {
    if (error instanceof DraftError) return { ok: false, error: error.message };
    throw error;
  }
}

/** Website images: logo and gallery photos. */
export const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function checkImage(file: { size: number; type: string }): string | null {
  if (!IMAGE_TYPES[file.type]) return "Use a JPG, PNG or WebP image.";
  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) return "Images can be up to 5 MB.";
  return null;
}
