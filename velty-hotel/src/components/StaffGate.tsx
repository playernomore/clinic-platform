import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";

import { getSupabase, type Property, type PropertyPayload, type RoomType } from "../lib/api";
import { navigate } from "../lib/router";

export type StaffRole = "owner" | "manager" | "frontdesk" | "housekeeping";
export type StaffContext = {
  supabase: SupabaseClient;
  session: Session;
  property: Property;
  roomTypes: RoomType[];
  role: StaffRole;
  /** Re-reads /api/property after setup changes (room types, rates). */
  refreshPayload: () => Promise<void>;
};

type GateState =
  | { status: "checking" }
  | { status: "signed_out" }
  | { status: "not_staff"; email: string }
  | { status: "ready"; session: Session; role: StaffRole };

/** Signs staff in with Supabase Auth and checks they belong to this property. */
export function StaffGate({
  payload,
  title,
  onRefresh,
  children,
}: {
  payload: PropertyPayload;
  title: string;
  onRefresh: () => Promise<void>;
  children: (ctx: StaffContext) => ReactNode;
}) {
  const supabase = getSupabase(payload.supabase);
  const [state, setState] = useState<GateState>({ status: "checking" });

  useEffect(() => {
    let active = true;
    async function resolve(session: Session | null) {
      if (!session) {
        if (active) setState({ status: "signed_out" });
        return;
      }
      const { data } = await supabase
        .from("property_members")
        .select("role")
        .eq("property_id", payload.property.id)
        .eq("user_id", session.user.id)
        .eq("is_active", true)
        .maybeSingle();
      if (!active) return;
      setState(
        data ? { status: "ready", session, role: data.role as StaffRole } : { status: "not_staff", email: session.user.email ?? "" },
      );
    }
    supabase.auth.getSession().then(({ data }) => resolve(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      void resolve(session);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase, payload.property.id]);

  if (state.status === "checking") return <div className="p-6 text-stone-500">Checking your sign-in…</div>;
  if (state.status === "signed_out") {
    return <LoginForm supabase={supabase} propertyName={payload.property.name} slug={payload.property.slug} title={title} />;
  }
  if (state.status === "not_staff") {
    return (
      <div className="mx-auto max-w-md p-6">
        <p className="font-semibold">{state.email} isn&apos;t staff at {payload.property.name}.</p>
        <div className="mt-4 flex gap-2">
          <button className="btn-secondary" onClick={() => navigate("/login")}>Choose another property</button>
          <button className="btn-secondary" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </div>
    );
  }
  return (
    <>
      {children({
        supabase,
        session: state.session,
        property: payload.property,
        roomTypes: payload.roomTypes,
        role: state.role,
        refreshPayload: onRefresh,
      })}
    </>
  );
}

function LoginForm({ supabase, propertyName, slug, title }: { supabase: SupabaseClient; propertyName: string; slug: string; title: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) setError("Wrong email or password.");
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-50 p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-lg">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{propertyName}</p>
        <h1 className="mt-1 text-xl font-bold">{title} sign in</h1>
        <label className="label mt-5" htmlFor="email">Email</label>
        <input id="email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <label className="label mt-3" htmlFor="password">Password</label>
        <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
        <button className="btn-primary mt-5 w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <button type="button" className="mt-3 w-full text-sm text-stone-500 hover:underline" onClick={() => navigate(`/${slug}`)}>
          Back to booking page
        </button>
      </form>
    </div>
  );
}
