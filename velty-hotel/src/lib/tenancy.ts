import { parseRoute } from "../../server/tenant";

const STAFF_KEY = "velty.hotel.property";

/** The property staff picked at sign-in (kept on this device). */
export function staffPropertySlug(): string | null {
  try {
    return window.localStorage.getItem(STAFF_KEY);
  } catch {
    return null;
  }
}

export function setStaffPropertySlug(slug: string | null) {
  try {
    if (slug) window.localStorage.setItem(STAFF_KEY, slug);
    else window.localStorage.removeItem(STAFF_KEY);
  } catch {
    /* private mode: the picker shows again next time */
  }
}

/** The property this page is about: /[slug] and /[slug]/wifi name it; staff pages use the pick. */
export function currentPropertySlug(): string | null {
  const route = parseRoute(window.location.pathname);
  if (route.kind === "portal" || route.kind === "wifi") return route.slug;
  if (route.kind === "staff") return staffPropertySlug();
  return null;
}
