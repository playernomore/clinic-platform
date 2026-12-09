import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Layout } from "./components/Layout";
import { getApi, type Session } from "./lib/api";
import { navigate, usePathname } from "./lib/router";
import { SessionContext } from "./lib/session";
import { resolveStoreSlug } from "./lib/tenant";
import { InventoryPage } from "./pages/InventoryPage";
import { LoginPage } from "./pages/LoginPage";
import { PosPage } from "./pages/PosPage";
import { ReportsPage } from "./pages/ReportsPage";

type State = { kind: "loading" } | { kind: "signed-out" } | { kind: "error"; message: string } | { kind: "ready"; session: Session };

export function App() {
  const api = getApi();
  const path = usePathname();
  const [slug] = useState(() => (api.demo ? resolveStoreSlug() ?? "botika-demo" : resolveStoreSlug()));
  const [state, setState] = useState<State>({ kind: "loading" });
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    api
      .loadSession(slug)
      .then((session) => !cancelled && setState(session ? { kind: "ready", session } : { kind: "signed-out" }))
      .catch((e: unknown) => !cancelled && setState({ kind: "error", message: e instanceof Error ? e.message : String(e) }));
    return () => {
      cancelled = true;
    };
  }, [api, slug, version]);

  useEffect(() => {
    if (!["/pos", "/inventory", "/reports"].some((p) => path.startsWith(p))) navigate("/pos", true);
  }, [path]);

  if (!slug) {
    return (
      <Centered>
        <h1 className="text-xl font-semibold">Open your store&apos;s address</h1>
        <p className="mt-1 text-sm text-slate-600">
          Each pharmacy has its own link, like <code>yourstore.{import.meta.env.VITE_ROOT_DOMAIN || "veltysolutions.com"}</code>. On preview links add <code>?store=yourstore</code>.
        </p>
      </Centered>
    );
  }
  if (state.kind === "loading") return <Centered><Loader2 className="mx-auto size-6 animate-spin text-slate-400" /></Centered>;
  if (state.kind === "signed-out") return <LoginPage slug={slug} onSignedIn={refresh} />;
  if (state.kind === "error") {
    return (
      <Centered>
        <p className="text-sm text-red-800">{state.message}</p>
        <button type="button" className="btn-secondary mt-3" onClick={async () => { await api.signOut(); refresh(); }}>Sign in as someone else</button>
      </Centered>
    );
  }

  const signOut = async () => {
    await api.signOut();
    refresh();
  };

  return (
    <SessionContext.Provider value={state.session}>
      <Layout onSignOut={signOut}>
        {path.startsWith("/inventory") ? <InventoryPage onStoreChanged={refresh} /> : path.startsWith("/reports") ? <ReportsPage onStoreChanged={refresh} /> : <PosPage />}
      </Layout>
    </SessionContext.Provider>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">{children}</div>
    </div>
  );
}
