import type { Json } from "@/types/database";

/** One opening window on a weekday. `day` is 0 = Sunday … 6 = Saturday; times are "HH:MM" Manila time. */
export type ScheduleWindow = { day: number; open: string; close: string };

export type ClinicDoctor = {
  id: string;
  name: string;
  title: string;
  bio: string | null;
  /** Branch ids this doctor sees patients at. Empty = all branches. */
  branches: string[];
  /** Max online bookings per day for this doctor (overrides maxDailyPerDoctor). */
  maxDaily: number | null;
};

export type ClinicBranch = {
  id: string;
  name: string;
  address: string;
  phone: string | null;
  /** Branch-specific schedule; falls back to the clinic schedule when empty. */
  schedule: ScheduleWindow[];
};

export type ClinicService = { name: string; description: string };
/** caption may be "" (photo without a caption); url null = placeholder tile. */
export type GalleryItem = { caption: string; url: string | null };

/** Typed view of clinics.theme_config with safe defaults. */
export type ClinicTheme = {
  /** Clinic logo: https URL (clinic-public bucket) or a demo image path. */
  logoUrl: string | null;
  specialty: string | null;
  tagline: string | null;
  about: string | null;
  primaryColor: string;
  accentColor: string;
  city: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  hours: { days: string; time: string }[];
  schedule: ScheduleWindow[];
  slotMinutes: number;
  /** Online booking limits (010). Walk-ins are never limited. */
  slotCapacity: number;
  maxDailyPerDoctor: number | null;
  maxDailyPerBranch: number | null;
  /** Patient cancel/reschedule link (012). Off when false. */
  patientChanges: boolean;
  /** Changes allowed until this many hours before the visit (0-168, default 2). */
  manageCutoffHours: number;
  /** QR check-in (017): patients without a visit today may join as walk-ins. Default on. */
  selfWalkIns: boolean;
  /** 019: SMS confirmations and reminders in English or Taglish. Email stays English. */
  smsLanguage: "en" | "taglish";
  /** 020: Data Protection Officer for the printable privacy kit (Settings > Privacy). */
  privacy: { dpoName: string; dpoEmail: string | null; dpoPhone: string | null } | null;
  hmos: string[];
  services: ClinicService[];
  gallery: GalleryItem[];
  doctors: ClinicDoctor[];
  branches: ClinicBranch[];
};

const HEX_COLOR = /^#[0-9a-f]{3,8}$/i;
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

type JsonRecord = Record<string, Json | undefined>;

function asRecord(value: Json | undefined): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function asString(value: Json | undefined): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asColor(value: Json | undefined, fallback: string): string {
  const color = asString(value);
  return color && HEX_COLOR.test(color) ? color : fallback;
}

/** Image sources we render: https (Supabase clinic-public) or the demo image route. */
export const DEMO_IMAGE_PREFIX = "/api/demo/public-files/";
export function isAllowedImageUrl(url: string | null | undefined): url is string {
  return !!url && (/^https:\/\/[^\s"'<>]+$/.test(url) || /^\/api\/demo\/public-files\/[0-9a-f-]{36}$/.test(url));
}

function asImage(value: Json | undefined): string | null {
  const url = asString(value);
  return isAllowedImageUrl(url) ? url : null;
}

function asStringList(value: Json | undefined): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && !!item.trim())
    : [];
}

function asList<T>(value: Json | undefined, map: (item: JsonRecord, index: number) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.map((item, index) => map(asRecord(item), index)).filter((item): item is T => item !== null);
}

/** "Dra. Maria Santos" -> "dra-maria-santos". Used for doctor/branch ids and URLs. */
export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function parseSchedule(value: Json | undefined): ScheduleWindow[] {
  return asList(value, (row) => {
    const day = typeof row.day === "number" ? row.day : NaN;
    const open = asString(row.open);
    const close = asString(row.close);
    if (!Number.isInteger(day) || day < 0 || day > 6) return null;
    if (!open || !close || !HH_MM.test(open) || !HH_MM.test(close) || open >= close) return null;
    return { day, open, close };
  });
}

function uniqueIds<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => item.id && !seen.has(item.id) && seen.add(item.id));
}

/** Whole number in [min, max], else the fallback. Mirrors theme_int() in 010. */
export function asLimit(value: Json | undefined, max: number): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max ? value : null;
}

/** Mirrors manage_cutoff_hours() in 012: whole hours 0-168, else 2. */
export function asCutoffHours(value: Json | undefined): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_CUTOFF_HOURS ? value : 2;
}

export const MAX_CUTOFF_HOURS = 168;
export const MAX_SLOT_CAPACITY = 10;
export const MAX_DAILY_LIMIT = 10000;

export function parseThemeConfig(raw: Json): ClinicTheme {
  const theme = asRecord(raw);
  const slotMinutes = typeof theme.slotMinutes === "number" ? theme.slotMinutes : 30;

  return {
    logoUrl: asImage(theme.logoUrl),
    specialty: asString(theme.specialty),
    tagline: asString(theme.tagline),
    about: asString(theme.about),
    primaryColor: asColor(theme.primaryColor, "#0f172a"),
    accentColor: asColor(theme.accentColor, "#f8fafc"),
    city: asString(theme.city),
    phone: asString(theme.phone),
    email: asString(theme.email),
    address: asString(theme.address),
    hours: asList(theme.hours, (row) => {
      const days = asString(row.days);
      const time = asString(row.time);
      return days && time ? { days, time } : null;
    }),
    schedule: parseSchedule(theme.schedule),
    slotMinutes: [15, 20, 30, 45, 60].includes(slotMinutes) ? slotMinutes : 30,
    slotCapacity: Math.min(asLimit(theme.slotCapacity, MAX_DAILY_LIMIT) ?? 1, MAX_SLOT_CAPACITY),
    maxDailyPerDoctor: asLimit(theme.maxDailyPerDoctor, MAX_DAILY_LIMIT),
    maxDailyPerBranch: asLimit(theme.maxDailyPerBranch, MAX_DAILY_LIMIT),
    patientChanges: theme.patientChanges !== false,
    manageCutoffHours: asCutoffHours(theme.manageCutoffHours),
    selfWalkIns: theme.selfWalkIns !== false,
    smsLanguage: theme.smsLanguage === "taglish" ? "taglish" : "en",
    privacy: parsePrivacy(theme.privacy),
    hmos: asStringList(theme.hmos),
    services: asList(theme.services, (row) => {
      const name = asString(row.name);
      return name ? { name, description: asString(row.description) ?? "" } : null;
    }),
    gallery: asList(theme.gallery, (row) => {
      const caption = asString(row.caption) ?? "";
      // Only https URLs (clinic-public bucket) or demo image paths are allowed as image sources.
      const url = asImage(row.url);
      return caption || url ? { caption, url } : null;
    }),
    doctors: uniqueIds(
      asList(theme.doctors, (row) => {
        const name = asString(row.name);
        if (!name) return null;
        return {
          id: asString(row.id) ?? slugify(name),
          name,
          title: asString(row.title) ?? "",
          bio: asString(row.bio),
          branches: asStringList(row.branches),
          maxDaily: asLimit(row.maxDaily, MAX_DAILY_LIMIT),
        };
      }),
    ),
    branches: uniqueIds(
      asList(theme.branches, (row) => {
        const name = asString(row.name);
        if (!name) return null;
        return {
          id: asString(row.id) ?? slugify(name),
          name,
          address: asString(row.address) ?? "",
          phone: asString(row.phone),
          schedule: parseSchedule(row.schedule),
        };
      }),
    ),
  };
}

/** Doctors who see patients at a branch (doctors with no branch list work everywhere). */
export function doctorsForBranch(theme: ClinicTheme, branchId: string | null): ClinicDoctor[] {
  if (!branchId) return theme.doctors;
  return theme.doctors.filter((doctor) => !doctor.branches.length || doctor.branches.includes(branchId));
}

/** The weekly schedule that applies to a branch. */
export function scheduleForBranch(theme: ClinicTheme, branchId: string | null): ScheduleWindow[] {
  const branch = theme.branches.find((item) => item.id === branchId);
  return branch?.schedule.length ? branch.schedule : theme.schedule;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "13:30" -> "1:30 PM", "12:00" -> "12:00 NN". */
export function formatClock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  if (h === 12 && m === 0) return "12:00 NN";
  const suffix = h < 12 ? "AM" : "PM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** Groups consecutive days with the same hours: Mon–Fri 9:00 AM – 5:00 PM. */
export function describeSchedule(schedule: ScheduleWindow[]): { days: string; time: string }[] {
  const byDay = new Map<number, string>();
  for (const window of [...schedule].sort((a, b) => a.day - b.day || a.open.localeCompare(b.open))) {
    const label = `${formatClock(window.open)} – ${formatClock(window.close)}`;
    byDay.set(window.day, byDay.has(window.day) ? `${byDay.get(window.day)}, ${label}` : label);
  }

  // Monday-first week, Sunday last (common for PH clinics).
  const order = [1, 2, 3, 4, 5, 6, 0].filter((day) => byDay.has(day));
  const rows: { days: string; time: string }[] = [];
  let start = 0;
  for (let i = 1; i <= order.length; i++) {
    const contiguous = i < order.length && (order[i] === order[i - 1] + 1 || (order[i] === 0 && order[i - 1] === 6));
    if (i < order.length && contiguous && byDay.get(order[i]) === byDay.get(order[start])) continue;
    const first = DAY_NAMES[order[start]];
    const last = DAY_NAMES[order[i - 1]];
    rows.push({ days: first === last ? first : `${first}–${last}`, time: byDay.get(order[start])! });
    start = i;
  }
  return rows;
}

/** Display hours: explicit `hours` text wins, else derived from the schedule. */
export function displayHours(theme: ClinicTheme, branchId: string | null = null) {
  const branch = theme.branches.find((item) => item.id === branchId);
  if (branch?.schedule.length) return describeSchedule(branch.schedule);
  return theme.hours.length ? theme.hours : describeSchedule(theme.schedule);
}

function parsePrivacy(raw: unknown): ClinicTheme["privacy"] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const dpoName = typeof row.dpoName === "string" ? row.dpoName.trim() : "";
  if (!dpoName) return null;
  const opt = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  return { dpoName, dpoEmail: opt(row.dpoEmail), dpoPhone: opt(row.dpoPhone) };
}
