import type { SupportCategory, SupportProduct, SupportStatus } from "@/types/database";

/**
 * Customer support tickets (025): labels and input checks shared by the clinic
 * app (/app/support), the Control Panel inbox (/admin/support) and the signed
 * API that VELTYStudio calls (/api/platform/v1/support), and the Business
 * Management App's endpoint (/api/erp/support). No server imports.
 */

export const SUPPORT_CATEGORIES: { value: SupportCategory; label: string }[] = [
  { value: "question", label: "Question" },
  { value: "problem", label: "Something is not working" },
  { value: "billing", label: "Billing or subscription" },
  { value: "feature", label: "Feature request" },
  { value: "other", label: "Other" },
];

export const SUPPORT_STATUSES: { value: SupportStatus; label: string; customerLabel: string }[] = [
  { value: "open", label: "Needs reply", customerLabel: "Waiting for VELTY" },
  { value: "waiting", label: "Waiting on customer", customerLabel: "VELTY replied" },
  { value: "closed", label: "Closed", customerLabel: "Closed" },
];

export const SUPPORT_STATUS_TONE: Record<SupportStatus, string> = {
  open: "bg-amber-100 text-amber-900",
  waiting: "bg-sky-100 text-sky-800",
  closed: "bg-slate-100 text-slate-700",
};

export const SUPPORT_PRODUCT_LABEL: Record<SupportProduct, string> = {
  care: "Clinic App",
  studio: "Photo Studio App",
  erp: "Business Management App",
};

export const SUBJECT_MAX = 140;
export const BODY_MAX = 5000;

export function isSupportCategory(value: unknown): value is SupportCategory {
  return SUPPORT_CATEGORIES.some((item) => item.value === value);
}

export function isSupportStatus(value: unknown): value is SupportStatus {
  return SUPPORT_STATUSES.some((item) => item.value === value);
}

export function isSupportProduct(value: unknown): value is SupportProduct {
  return value === "care" || value === "studio" || value === "erp";
}

export function categoryLabel(category: SupportCategory): string {
  return SUPPORT_CATEGORIES.find((item) => item.value === category)?.label ?? category;
}

export function statusLabel(status: SupportStatus, forCustomer = false): string {
  const item = SUPPORT_STATUSES.find((entry) => entry.value === status);
  return (forCustomer ? item?.customerLabel : item?.label) ?? status;
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 160;
}

/** Subject: one line, 3 to 140 characters. */
export function parseSubject(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const value = String(raw ?? "").trim().replace(/\s+/g, " ");
  if (value.length < 3) return { ok: false, error: "Add a short subject (at least 3 characters)." };
  return { ok: true, value: value.slice(0, SUBJECT_MAX) };
}

/** Message body: keeps line breaks, 1 to 5,000 characters. */
export function parseBody(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const value = String(raw ?? "").replace(/\r\n/g, "\n").trim();
  if (!value) return { ok: false, error: "Write a message first." };
  if (value.length > BODY_MAX) return { ok: false, error: `Keep the message under ${BODY_MAX.toLocaleString("en-PH")} characters.` };
  return { ok: true, value };
}
