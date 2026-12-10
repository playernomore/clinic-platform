/** Client-side navigation for the three screens; keeps `?property=` on dev hosts. */
export function navigate(path: string) {
  const property = new URLSearchParams(window.location.search).get("property");
  window.history.pushState({}, "", property ? `${path}?property=${encodeURIComponent(property)}` : path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
