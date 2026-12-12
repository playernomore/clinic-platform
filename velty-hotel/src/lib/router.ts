import { staffPath, type StaffSection } from "../../server/tenant";

/** Client-side navigation (paths only; the property comes from the path or the staff pick). */
export function navigate(path: string) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function goStaff(section: StaffSection) {
  navigate(staffPath(section));
}
