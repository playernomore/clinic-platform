/**
 * Patient cancel/reschedule link (012): pure rules shared by the page, the
 * demo store and the message builder. Mirrors manage_block_reason() in SQL.
 */

export const MANAGE_CODE_PATTERN = /^[A-Za-z0-9]{16}$/;
export const MAX_PATIENT_RESCHEDULES = 2;
export const MANAGE_MAX_ATTEMPTS = 5;
export const MANAGE_LOCK_MINUTES = 30;

export type ManageBlockReason =
  | "clinic_unavailable"
  | "cancelled"
  | "not_scheduled"
  | "disabled"
  | "cutoff"
  | "reschedule_limit";

export function manageBlockReason(
  input: {
    clinicActive: boolean;
    status: string;
    scheduledAt: string;
    patientChanges: boolean;
    cutoffHours: number;
  },
  now: Date,
): ManageBlockReason | null {
  const at = new Date(input.scheduledAt).getTime();
  if (!input.clinicActive) return "clinic_unavailable";
  if (input.status === "cancelled") return "cancelled";
  if (input.status !== "scheduled" || at <= now.getTime()) return "not_scheduled";
  if (!input.patientChanges) return "disabled";
  if (at - input.cutoffHours * 3_600_000 <= now.getTime()) return "cutoff";
  return null;
}

export function blockMessage(reason: ManageBlockReason, cutoffHours: number, phone: string | null): string {
  const call = phone ? ` Please call the clinic at ${phone}.` : " Please contact the clinic.";
  switch (reason) {
    case "cancelled":
      return "This booking has been cancelled.";
    case "cutoff":
      return `Online changes close ${cutoffHours === 1 ? "1 hour" : `${cutoffHours} hours`} before your visit.${call}`;
    case "reschedule_limit":
      return `This booking has already been moved ${MAX_PATIENT_RESCHEDULES} times.${call}`;
    case "disabled":
      return `This clinic takes changes by phone.${call}`;
    case "clinic_unavailable":
      return `Online changes are not available right now.${call}`;
    default:
      return "This visit can no longer be changed online.";
  }
}

/**
 * Full link for messages. Uses the clinic's own domain or subdomain when the
 * platform domain is set, otherwise NEXT_PUBLIC_SITE_URL + /sites/<slug>.
 */
/** Full public URL of a page on the clinic's site, e.g. "/verify/ABC" or "/checkin". */
export function clinicPublicUrl(
  clinic: { slug: string; custom_domain: string | null },
  path: string,
  env: { rootDomain?: string; siteUrl?: string } = {
    rootDomain: process.env.NEXT_PUBLIC_ROOT_DOMAIN,
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL,
  },
): string {
  if (clinic.custom_domain) return `https://${clinic.custom_domain}${path}`;
  const root = (env.rootDomain ?? "").replace(/:\d+$/, "").toLowerCase();
  if (root && root !== "localhost") return `https://${clinic.slug}.${root}${path}`;
  return `${(env.siteUrl ?? "").replace(/\/+$/, "")}/sites/${clinic.slug}${path}`;
}

export function manageUrl(
  clinic: { slug: string; custom_domain: string | null },
  code: string,
  env: { rootDomain?: string; siteUrl?: string } = {
    rootDomain: process.env.NEXT_PUBLIC_ROOT_DOMAIN,
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL,
  },
): string {
  if (clinic.custom_domain) return `https://${clinic.custom_domain}/m/${code}`;
  const root = (env.rootDomain ?? "").replace(/:\d+$/, "").toLowerCase();
  if (root && root !== "localhost") return `https://${clinic.slug}.${root}/m/${code}`;
  return `${(env.siteUrl ?? "").replace(/\/+$/, "")}/sites/${clinic.slug}/m/${code}`;
}
