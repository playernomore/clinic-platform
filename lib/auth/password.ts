/**
 * Password reset: shared rules for the clinic login (/login) and the VELTY
 * staff login (/admin/login). Each "audience" has its own pages and lands in
 * its own app after a new password is saved.
 */
export type ResetAudience = "clinic" | "admin";

export const RESET_PATHS = {
  clinic: { login: "/login", forgot: "/login/forgot", newPassword: "/login/new-password", home: "/app" },
  admin: {
    login: "/admin/login",
    forgot: "/admin/login/forgot",
    newPassword: "/admin/login/new-password",
    home: "/admin",
  },
} as const satisfies Record<ResetAudience, Record<string, string>>;

export const MIN_PASSWORD_LENGTH = 8;
/** bcrypt (Supabase Auth) ignores anything past 72 bytes. */
export const MAX_PASSWORD_LENGTH = 72;

export const LINK_EXPIRED_MESSAGE = "That link has expired or was already used. Request a new one.";

/** Where /auth/confirm may send someone: only the two new-password pages. */
export function audienceForNext(next: string | null): ResetAudience | null {
  if (next === RESET_PATHS.clinic.newPassword) return "clinic";
  if (next === RESET_PATHS.admin.newPassword) return "admin";
  return null;
}

/** null when the new password is fine, otherwise the message to show. */
export function checkNewPassword(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_LENGTH) {
    return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  }
  if (password !== confirm) return "The two passwords don't match.";
  return null;
}

/** Shared demo accounts (seed.sql) can never be reset from the public pages. */
export function isDemoAccountEmail(email: string): boolean {
  return email.toLowerCase().endsWith("@demo.clinic.test");
}
