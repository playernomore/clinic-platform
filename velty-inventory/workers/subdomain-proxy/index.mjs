// Forwards [store].veltysolutions.com to the VELTY Inventory Pages project.
// Store slugs follow the same rule as public.stores.slug.
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const RESERVED = new Set(["www", "app", "api", "admin"]);

const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const sub = url.hostname.split(".")[0];
    if (!SLUG.test(sub) || RESERVED.has(sub)) return fetch(request);

    const origin = new URL(env.PAGES_ORIGIN);
    url.protocol = origin.protocol;
    url.hostname = origin.hostname;
    url.port = "";
    const headers = new Headers(request.headers);
    headers.set("x-velty-store", sub);
    headers.set("x-forwarded-host", new URL(request.url).host);
    return fetch(new Request(url, { method: request.method, headers, body: request.body, redirect: "manual" }));
  },
};

export default worker;
