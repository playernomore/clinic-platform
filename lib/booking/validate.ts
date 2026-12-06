/** Input rules for the public booking form. Mirrored in book_public_appointment(). */

export type BookingFieldErrors = Partial<Record<"fullName" | "mobile" | "email" | "birthDate" | "consent" | "slot", string>>;

/** Accepts 09XXXXXXXXX, +639XXXXXXXXX or 639XXXXXXXXX (spaces/dashes ok). Returns 09XXXXXXXXX or null. */
export function normalizePhMobile(raw: string): string | null {
  let digits = raw.replace(/[^\d]/g, "");
  if (/^639\d{9}$/.test(digits)) digits = `0${digits.slice(2)}`;
  return /^09\d{9}$/.test(digits) ? digits : null;
}

export function normalizeName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

export function validateFullName(name: string): string | null {
  if (name.length < 2) return "Please enter the patient's full name.";
  if (name.length > 120) return "Name is too long.";
  if (!/\p{L}/u.test(name)) return "Please enter a valid name.";
  return null;
}

/** Optional YYYY-MM-DD birth date, not in the future (relative to `today`). */
export function validateBirthDate(value: string, today: string): string | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "1900-01-01") return "Please enter a valid birth date.";
  if (value > today) return "Birth date cannot be in the future.";
  return null;
}

/** Optional email for the confirmation. Returns "" for blank, null when invalid. */
export function normalizeEmail(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (!value) return "";
  if (value.length > 254) return null;
  return /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i.test(value) ? value : null;
}
