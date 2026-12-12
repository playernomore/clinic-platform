import { NextResponse, type NextRequest } from "next/server";

import { ADMIN_LOGIN_PATH, DEMO_ADMIN_COOKIE, hasDemoAdminSession } from "@/lib/admin/session";
import { getPublicClinicByDomain } from "@/lib/clinic-directory";
import {
  isAdminOnlyPath,
  isControlPanelHost,
  isControlPanelPath,
  isControlPanelSeparated,
} from "@/lib/control-panel";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { DEMO_STAFF_COOKIE, hasDemoStaffSession } from "@/lib/staff/session";
import { updateSession } from "@/lib/supabase/proxy";
import { PRICING_GATE_URL, canSeePricing, markSawDemo } from "@/lib/pricing-gate";
import {
  DEMO_COOKIE,
  DEMO_HOST_DEFAULT_SLUG,
  DEMO_PARAM,
  MARKETING_HEADER,
  TENANT_HEADER,
  getRequestHost,
  isDemoHost,
  isDemoModeEnabled,
  isDemoSlug,
  isValidSlug,
  legacyHostRedirect,
  resolveTenantFromHost,
} from "@/lib/tenant";

/** VELTY Care's public landing page (velty-website project). */
const LANDING_URL = "https://veltysolutions.com/care";

/** Paths that belong to the platform itself and are never rewritten to a clinic site. */
function isPlatformPath(pathname: string): boolean {
  return ["/app", "/settings", "/admin", "/login", "/signup", "/auth", "/api", "/sites", "/pricing"].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * A demo host may only run on a demo-only deployment: demo mode on and no
 * Supabase connection at all, so every read and write goes to the in-memory
 * demo store. If someone connects this Worker to the real database, the demo
 * host goes offline instead of exposing clinic data.
 */
function isDemoOnlyDeployment(): boolean {
  return (
    isDemoModeEnabled() &&
    !isSupabaseConfigured() &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL &&
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export async function proxy(request: NextRequest) {
  const response = await route(request);
  const host = getRequestHost(request.headers);
  if (isDemoHost(host) || isControlPanelHost(host)) {
    response.headers.set("x-robots-tag", "noindex, nofollow");
  }
  if (isDemoHost(host)) markSawDemo(response, host);
  return response;
}

async function route(request: NextRequest): Promise<NextResponse> {
  const { pathname, searchParams } = request.nextUrl;
  const demoHost = isDemoHost(getRequestHost(request.headers));

  // Old app address (veltycare.veltysolutions.com) → care.veltysolutions.com, same path.
  const legacyTarget = legacyHostRedirect(getRequestHost(request.headers), pathname);
  if (legacyTarget) {
    const url = request.nextUrl.clone();
    url.protocol = "https:";
    url.host = legacyTarget;
    url.port = "";
    return NextResponse.redirect(url, 301);
  }

  // 0. Demo host (demo.care.veltysolutions.com): fail closed unless this
  //    deployment cannot reach real data.
  if (demoHost && !isDemoOnlyDeployment()) {
    return new NextResponse("The VELTY Care demo is offline right now. Please try again later.", {
      status: 503,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }

  // 0b. Control panel address (controlpanel.veltysolutions.com): only /admin
  //     (plus /auth and /api). Production keeps /admin off every other address.
  if (isControlPanelHost(getRequestHost(request.headers))) {
    if (!isControlPanelPath(pathname)) {
      return NextResponse.redirect(new URL("/admin", request.url));
    }
  } else if (isControlPanelSeparated() && isAdminOnlyPath(pathname)) {
    return new NextResponse("Not found", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }

  // 0c. Demo first, then pricing: the live app's /pricing is for people who
  //     have tried a demo, signed-in customers and sales links (lib/pricing-gate.ts).
  if (pathname === "/pricing" && !isDemoModeEnabled() && !canSeePricing(request)) {
    return NextResponse.redirect(PRICING_GATE_URL);
  }

  const demoEnabled = isDemoModeEnabled();
  // On a demo host only the fictional demo tenants can be selected.
  const allowedDemoSlug = demoHost ? isDemoSlug : isValidSlug;

  // 1. Demo switcher: ?demo=<slug> selects a tenant, ?demo=off clears it.
  const demoParam = demoEnabled ? searchParams.get(DEMO_PARAM) : null;
  let demoSlug: string | null = demoEnabled ? request.cookies.get(DEMO_COOKIE)?.value ?? null : null;
  let demoCookieChange: "set" | "clear" | null = null;
  if (demoParam === "off") {
    demoSlug = null;
    demoCookieChange = "clear";
  } else if (allowedDemoSlug(demoParam)) {
    demoSlug = demoParam;
    demoCookieChange = "set";
  }
  if (!allowedDemoSlug(demoSlug)) demoSlug = null;

  let response: NextResponse;

  if (isPlatformPath(pathname)) {
    // 2. Platform routes: refresh the auth session and guard /app/* and /admin/*
    //    (the clinic app signs in at /login, VELTY staff at /admin/login).
    const { response: sessionResponse, userId: supabaseUserId } = await updateSession(request);
    response = sessionResponse;
    // Demo sessions: only honoured when Supabase is not configured. The clinic
    // demo login (demo_staff) and the VELTY staff demo (demo_admin) are separate.
    const demoClinic = hasDemoStaffSession(request.cookies.get(DEMO_STAFF_COOKIE)?.value);
    const demoAdmin = hasDemoAdminSession(request.cookies.get(DEMO_ADMIN_COOKIE)?.value);
    const clinicUserId = supabaseUserId ?? (demoClinic ? "demo" : null);
    const adminUserId = supabaseUserId ?? (demoAdmin ? "demo-admin" : null);

    if (isUnder(pathname, ADMIN_LOGIN_PATH)) {
      // VELTY staff sign-in: open to everyone. A demo admin goes straight in;
      // Supabase users are checked against platform_admins on the page itself.
      if (demoAdmin) response = redirectWithCookies(new URL("/admin", request.url), sessionResponse);
    } else if (isUnder(pathname, "/admin")) {
      if (!adminUserId) {
        const loginUrl = new URL(ADMIN_LOGIN_PATH, request.url);
        loginUrl.searchParams.set("next", pathname);
        response = redirectWithCookies(loginUrl, sessionResponse);
      }
    } else if ((isUnder(pathname, "/app") || isUnder(pathname, "/settings")) && !clinicUserId) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      response = redirectWithCookies(loginUrl, sessionResponse);
    } else if (isUnder(pathname, "/settings")) {
      // Short app addresses (e.g. care.veltysolutions.com/settings/billing) serve /app/settings/*.
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = `/app${pathname}`;
      response = NextResponse.rewrite(rewriteUrl);
      sessionResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    } else if (pathname === "/login" && clinicUserId) {
      response = redirectWithCookies(new URL("/app", request.url), sessionResponse);
    }
  } else {
    // 3. Public traffic: resolve the clinic and rewrite to /sites/[clinicSlug].
    const hostTenant = resolveTenantFromHost(getRequestHost(request.headers));
    let clinicSlug: string | null = null;

    if (demoHost) {
      clinicSlug = demoSlug ?? DEMO_HOST_DEFAULT_SLUG; // never a real clinic
    } else if (demoParam && demoSlug) {
      clinicSlug = demoSlug; // an explicit switch always wins
    } else if (hostTenant?.kind === "slug") {
      clinicSlug = hostTenant.value;
    } else if (hostTenant?.kind === "domain") {
      clinicSlug = (await getPublicClinicByDomain(hostTenant.value))?.slug ?? null;
    } else {
      clinicSlug = demoSlug; // platform host with an active demo
    }

    if (clinicSlug) {
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = `/sites/${clinicSlug}${pathname === "/" ? "" : pathname}`;
      rewriteUrl.searchParams.delete(DEMO_PARAM);
      const headers = new Headers(request.headers);
      headers.set(TENANT_HEADER, clinicSlug);
      response = NextResponse.rewrite(rewriteUrl, { request: { headers } });
    } else if (pathname === "/" && !demoEnabled) {
      // Live app root: the public landing page is veltysolutions.com/care; signed-in staff go to the app.
      const signedIn = request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
      response = signedIn ? NextResponse.redirect(new URL("/app", request.url)) : NextResponse.redirect(LANDING_URL);
    } else {
      // Platform sales page: the Sales Demo Bar (which shows prices) stays hidden here.
      const headers = new Headers(request.headers);
      headers.set(MARKETING_HEADER, "1");
      response = NextResponse.next({ request: { headers } });
    }
  }

  if (demoCookieChange === "set" && demoSlug) {
    response.cookies.set(DEMO_COOKIE, demoSlug, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 8,
    });
  } else if (demoCookieChange === "clear") {
    response.cookies.delete(DEMO_COOKIE);
  }

  return response;
}

/** Redirect while keeping any refreshed Supabase session cookies. */
function redirectWithCookies(url: URL, from: NextResponse): NextResponse {
  const redirect = NextResponse.redirect(url);
  from.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  return redirect;
}

export const config = {
  matcher: [
    // Everything except Next.js internals and static files.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
  ],
};
