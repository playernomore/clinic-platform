import { useCallback, useEffect, useState, type ReactNode } from "react";

import { parseRoute, type Route, type StaffSection } from "../server/tenant";
import { fetchProperty, type PropertyPayload } from "./lib/api";
import { navigate } from "./lib/router";
import { staffPropertySlug } from "./lib/tenancy";
import { Billing } from "./pages/Billing";
import { BookingPage } from "./pages/BookingPage";
import { DotReport } from "./pages/DotReport";
import { FrontDesk } from "./pages/FrontDesk";
import { GuestWifi } from "./pages/GuestWifi";
import { Housekeeping } from "./pages/Housekeeping";
import { Landing } from "./pages/Landing";
import { Login } from "./pages/Login";
import { Setup } from "./pages/Setup";
import { StaffChat } from "./pages/StaffChat";
import { StaffFiles } from "./pages/StaffFiles";
import { StaffGate, type StaffContext } from "./components/StaffGate";

function usePath(): string {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return path.replace(/\/+$/, "") || "/";
}

type LoadState =
  | { status: "loading" }
  | { status: "missing"; slug: string }
  | { status: "error"; slug: string; message: string }
  | { status: "ready"; slug: string; data: PropertyPayload };

const STAFF_SCREENS: Record<StaffSection, { title: string; render: (ctx: StaffContext) => ReactNode }> = {
  frontdesk: { title: "Front desk", render: (ctx) => <FrontDesk {...ctx} /> },
  housekeeping: { title: "Housekeeping", render: (ctx) => <Housekeeping {...ctx} /> },
  setup: { title: "Rooms & rates", render: (ctx) => <Setup {...ctx} /> },
  chat: { title: "Staff chat", render: (ctx) => <StaffChat {...ctx} /> },
  files: { title: "Shared files", render: (ctx) => <StaffFiles {...ctx} /> },
  reports: { title: "Reports", render: (ctx) => <DotReport {...ctx} /> },
  billing: { title: "Billing", render: (ctx) => <Billing {...ctx} /> },
};

/**
 * hotel.veltysolutions.com
 *   /                 landing           /login              staff sign-in + property picker
 *   /frontdesk[/x]    staff workspace   /[slug], /[slug]/wifi   guest pages
 */
export function App() {
  const path = usePath();
  const route = parseRoute(path);
  const slug = propertySlugFor(route);
  const [state, setState] = useState<LoadState>({ status: "loading" });

  const load = useCallback(async (s: string) => {
    const data = await fetchProperty(s);
    setState(data ? { status: "ready", slug: s, data } : { status: "missing", slug: s });
  }, []);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    fetchProperty(slug)
      .then((data) => active && setState(data ? { status: "ready", slug, data } : { status: "missing", slug }))
      .catch((e: Error) => active && setState({ status: "error", slug, message: e.message }));
    return () => {
      active = false;
    };
  }, [slug]);

  const title = pageTitle(route, state.status === "ready" && state.slug === slug ? state.data.property.name : null);
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);

  useEffect(() => {
    // Staff without a picked property sign in (and pick) first.
    if (route.kind === "staff" && !slug) navigate("/login");
  }, [route.kind, slug]);

  if (route.kind === "landing") return <Landing />;
  if (route.kind === "login") return <Login />;
  if (route.kind === "not_found") return <NotFound />;
  if (!slug) return <Centered>Opening sign-in…</Centered>;

  // A state left from another slug counts as loading until the new fetch lands.
  if (state.status === "loading" || state.slug !== slug) return <Centered>Loading…</Centered>;
  if (state.status === "error") return <Centered>{state.message}</Centered>;
  if (state.status === "missing") {
    return route.kind === "staff" ? (
      <Centered>
        <p className="text-lg font-semibold">That property isn&apos;t available.</p>
        <button className="btn-secondary mt-4" onClick={() => navigate("/login")}>Choose a property</button>
      </Centered>
    ) : (
      <NotFound />
    );
  }

  const { data } = state;
  const refresh = () => load(slug);

  if (route.kind === "staff") {
    const screen = STAFF_SCREENS[route.section];
    return (
      <StaffGate payload={data} title={screen.title} onRefresh={refresh}>
        {(ctx) => screen.render(ctx)}
      </StaffGate>
    );
  }
  if (route.kind === "wifi") return <GuestWifi payload={data} />;
  return <BookingPage payload={data} />;
}

function pageTitle(route: Route, propertyName: string | null): string | null {
  if (!propertyName) return null;
  if (route.kind === "staff") return `${STAFF_SCREENS[route.section].title} · ${propertyName}`;
  if (route.kind === "wifi") return `WiFi · ${propertyName}`;
  return propertyName;
}

function propertySlugFor(route: Route): string | null {
  if (route.kind === "portal" || route.kind === "wifi") return route.slug;
  if (route.kind === "staff") return staffPropertySlug();
  return null;
}

function NotFound() {
  return (
    <Centered>
      <p className="text-lg font-semibold">VELTY Hotel</p>
      <p className="mt-2 text-stone-600">Nothing lives at this address. Check the link from your hotel or resort.</p>
      <button className="btn-secondary mt-4" onClick={() => navigate("/")}>Go to VELTY Hotel</button>
    </Centered>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">{children}</div>;
}
