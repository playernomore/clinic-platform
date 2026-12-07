import { isDemoStaffEnabled } from "@/lib/staff/session";

/**
 * Demo VELTY staff session for the control center (/admin). Separate from the
 * clinic demo login (demo_staff), so signing in to a demo clinic never opens
 * /admin. Only honoured in demo mode with no Supabase configured; with
 * Supabase, platform_admins + is_platform_admin() decide.
 */
export const DEMO_ADMIN_COOKIE = "demo_admin";
export const DEMO_ADMIN_VALUE = "velty";
export const DEMO_ADMIN_USER_ID = "00000000-0000-4000-8000-00000000ad01";

/** Where VELTY Solutions staff sign in. Never linked from clinic-facing pages. */
export const ADMIN_LOGIN_PATH = "/admin/login";

export function hasDemoAdminSession(cookieValue: string | undefined | null): boolean {
  return isDemoStaffEnabled() && cookieValue === DEMO_ADMIN_VALUE;
}

/** Only same-site paths inside the control center, e.g. "/admin/leads". */
export function safeAdminNext(value: unknown): string {
  if (typeof value !== "string") return "/admin";
  if (value !== "/admin" && !value.startsWith("/admin/")) return "/admin";
  if (value.startsWith(ADMIN_LOGIN_PATH)) return "/admin";
  return value;
}
