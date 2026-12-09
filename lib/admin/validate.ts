import type { ClinicStatus, MemberRole, PlanTier } from "@/types/database";
import { isValidSlug } from "@/lib/tenant";

/** Pure input checks for the platform admin panel and staff invites. */

const RESERVED_SLUGS = new Set(["www", "app", "admin", "api", "login", "signup", "auth", "sites", "mail", "status", "help", "demo", "care", "studio", "inventory"]);
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i;
const DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const GIB = 1024 ** 3;

export const TIERS: PlanTier[] = ["A", "B", "C"];
export const ROLES: MemberRole[] = ["owner", "doctor", "secretary"];
export const INVITE_ROLES: MemberRole[] = ["doctor", "secretary", "owner"];

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export function parseSlug(raw: unknown): Parsed<string> {
  const slug = String(raw ?? "").trim().toLowerCase();
  if (!isValidSlug(slug)) return { ok: false, error: "Use 1–63 lowercase letters, numbers or dashes for the web address." };
  if (RESERVED_SLUGS.has(slug)) return { ok: false, error: `“${slug}” is reserved. Pick another web address.` };
  return { ok: true, value: slug };
}

export function parseEmail(raw: unknown): Parsed<string> {
  const email = String(raw ?? "").trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return { ok: false, error: "Enter a valid email address." };
  return { ok: true, value: email };
}

/** Empty = no custom domain. */
export function parseDomain(raw: unknown): Parsed<string | null> {
  const domain = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  if (!domain) return { ok: true, value: null };
  if (!DOMAIN.test(domain)) return { ok: false, error: "Enter a domain like www.santosclinic.ph (no https://)." };
  return { ok: true, value: domain };
}

export function parseTier(raw: unknown): Parsed<PlanTier> {
  const tier = String(raw ?? "");
  return TIERS.includes(tier as PlanTier) ? { ok: true, value: tier as PlanTier } : { ok: false, error: "Pick a package." };
}

export function parseRole(raw: unknown, allowed: MemberRole[] = ROLES): Parsed<MemberRole> {
  const role = String(raw ?? "");
  return allowed.includes(role as MemberRole) ? { ok: true, value: role as MemberRole } : { ok: false, error: "Pick a role." };
}

export function parseStatus(raw: unknown): Parsed<ClinicStatus> {
  const status = String(raw ?? "");
  return status === "active" || status === "suspended"
    ? { ok: true, value: status }
    : { ok: false, error: "Unknown status." };
}

export function parseName(raw: unknown, label = "Clinic name"): Parsed<string> {
  const name = String(raw ?? "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 120) return { ok: false, error: `${label} must be 2–120 characters.` };
  return { ok: true, value: name };
}

/** Seat override: whole number 0–999 (999 shows as Unlimited). */
export function parseSeats(raw: unknown, label: string): Parsed<number> {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 999) return { ok: false, error: `${label} must be 0–999.` };
  return { ok: true, value };
}

/** Storage quota typed in GB (1–10,000). */
export function parseQuotaGb(raw: unknown): Parsed<number> {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 1 || value > 10000) return { ok: false, error: "Storage quota must be 1–10,000 GB." };
  return { ok: true, value: Math.round(value * GIB) };
}

export function bytesToGb(bytes: number): number {
  return Math.round((bytes / GIB) * 10) / 10;
}

export function roleName(role: MemberRole): string {
  return role === "secretary" ? "Front desk" : role === "doctor" ? "Doctor" : "Owner";
}
