import { useCallback, useEffect, useState, type ReactNode } from "react";

import { fetchProperty, type PropertyPayload } from "./lib/api";
import { BookingPage } from "./pages/BookingPage";
import { DotReport } from "./pages/DotReport";
import { Setup } from "./pages/Setup";
import { FrontDesk } from "./pages/FrontDesk";
import { GuestWifi } from "./pages/GuestWifi";
import { Housekeeping } from "./pages/Housekeeping";
import { StaffChat } from "./pages/StaffChat";
import { StaffFiles } from "./pages/StaffFiles";
import { StaffGate } from "./components/StaffGate";


function usePath(): string {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return path.replace(/\/+$/, "") || "/";
}

type LoadState = { status: "loading" } | { status: "missing" } | { status: "error"; message: string } | { status: "ready"; data: PropertyPayload };

export function App() {
  const path = usePath();
  const [state, setState] = useState<LoadState>({ status: "loading" });

  const refresh = useCallback(async () => {
    const data = await fetchProperty();
    if (data) setState({ status: "ready", data });
  }, []);

  useEffect(() => {
    let active = true;
    fetchProperty()
      .then((data) => active && setState(data ? { status: "ready", data } : { status: "missing" }))
      .catch((e: Error) => active && setState({ status: "error", message: e.message }));
    return () => {
      active = false;
    };
  }, []);

  if (state.status === "loading") return <Centered>Loading…</Centered>;
  if (state.status === "error") return <Centered>{state.message}</Centered>;
  if (state.status === "missing") {
    return (
      <Centered>
        <p className="text-lg font-semibold">VELTY Hotel</p>
        <p className="mt-2 text-stone-600">No property lives at this address. Check the link from your hotel or resort.</p>
      </Centered>
    );
  }

  const { data } = state;
  setDocumentTitle(data.property.name, path);

  if (path === "/frontdesk") {
    return (
      <StaffGate payload={data} title="Front desk" onRefresh={refresh}>
        {(ctx) => <FrontDesk {...ctx} />}
      </StaffGate>
    );
  }
  if (path === "/housekeeping") {
    return (
      <StaffGate payload={data} title="Housekeeping" onRefresh={refresh}>
        {(ctx) => <Housekeeping {...ctx} />}
      </StaffGate>
    );
  }
  if (path === "/setup") {
    return (
      <StaffGate payload={data} title="Rooms & rates" onRefresh={refresh}>
        {(ctx) => <Setup {...ctx} />}
      </StaffGate>
    );
  }
  if (path === "/chat") {
    return (
      <StaffGate payload={data} title="Staff chat" onRefresh={refresh}>
        {(ctx) => <StaffChat {...ctx} />}
      </StaffGate>
    );
  }
  if (path === "/files") {
    return (
      <StaffGate payload={data} title="Shared files" onRefresh={refresh}>
        {(ctx) => <StaffFiles {...ctx} />}
      </StaffGate>
    );
  }
  if (path === "/reports") {
    return (
      <StaffGate payload={data} title="Reports" onRefresh={refresh}>
        {(ctx) => <DotReport {...ctx} />}
      </StaffGate>
    );
  }
  if (path === "/wifi") return <GuestWifi payload={data} />;
  return <BookingPage payload={data} />;
}

function setDocumentTitle(name: string, path: string) {
  const sections: Record<string, string> = { "/frontdesk": "Front desk · ", "/housekeeping": "Housekeeping · ", "/reports": "DOT report · ", "/setup": "Rooms & rates · ", "/wifi": "WiFi · ", "/chat": "Chat · ", "/files": "Files · " };
  const section = sections[path] ?? "";
  document.title = `${section}${name}`;
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">{children}</div>;
}
