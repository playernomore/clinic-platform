import { useEffect, useState, type FormEvent } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";

import { staffPath } from "../../server/tenant";
import { fetchConfig, getSupabase } from "../lib/api";
import { navigate } from "../lib/router";
import { setStaffPropertySlug, staffPropertySlug } from "../lib/tenancy";

type Membership = { role: string; property: { slug: string; name: string } };

/**
 * /login: staff sign in once on any device (phone, tablet or the desk PC),
 * then pick the property they are working at (Package C owners have two).
 */
export function Login() {
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Sign in · VELTY Hotel";
    let unsub: (() => void) | undefined;
    fetchConfig()
      .then((config) => {
        const client = getSupabase(config.supabase);
        setSupabase(client);
        client.auth.getSession().then(({ data }) => setSession(data.session));
        const { data } = client.auth.onAuthStateChange((_e, s) => setSession(s));
        unsub = () => data.subscription.unsubscribe();
      })
      .catch((e: Error) => setError(e.message));
    return () => unsub?.();
  }, []);

  if (error) return <Shell><p className="text-sm text-red-700">{error}</p></Shell>;
  if (!supabase || session === undefined) return <Shell><p className="text-stone-500">Checking your sign-in…</p></Shell>;
  if (!session) return <SignInForm supabase={supabase} />;
  return <PropertyPicker supabase={supabase} session={session} />;
}

function SignInForm({ supabase }: { supabase: SupabaseClient }) {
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
    <Shell>
      <form onSubmit={submit}>
        <h1 className="text-xl font-bold">Staff sign in</h1>
        <p className="mt-1 text-sm text-stone-500">Front desk, housekeeping and owners. Works on any phone, tablet or PC.</p>
        <label className="label mt-5" htmlFor="email">Email</label>
        <input id="email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <label className="label mt-3" htmlFor="password">Password</label>
        <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
        <button className="btn-primary mt-5 w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </Shell>
  );
}

function PropertyPicker({ supabase, session }: { supabase: SupabaseClient; session: Session }) {
  const [list, setList] = useState<Membership[] | null>(null);

  useEffect(() => {
    let active = true;
    supabase
      .from("property_members")
      .select("role, property:properties(slug, name)")
      .eq("user_id", session.user.id)
      .eq("is_active", true)
      .then(({ data }) => {
        if (!active) return;
        const rows = ((data ?? []) as unknown as Membership[]).filter((m) => m.property);
        setList(rows);
        // One property (most staff): go straight in, unless they came here to switch.
        const current = staffPropertySlug();
        if (rows.length === 1 && current !== rows[0].property.slug) open(rows[0]);
      });
    return () => {
      active = false;
    };
  }, [supabase, session.user.id]);

  function open(m: Membership) {
    setStaffPropertySlug(m.property.slug);
    navigate(staffPath(m.role === "housekeeping" ? "housekeeping" : "frontdesk"));
  }

  async function signOut() {
    setStaffPropertySlug(null);
    await supabase.auth.signOut();
  }

  return (
    <Shell>
      <h1 className="text-xl font-bold">Choose a property</h1>
      <p className="mt-1 text-sm text-stone-500">Signed in as {session.user.email}</p>
      {list === null && <p className="mt-4 text-stone-500">Loading…</p>}
      {list?.length === 0 && <p className="mt-4 text-sm text-stone-700">This account isn&apos;t staff at any property yet. Ask the owner to add you.</p>}
      <ul className="mt-4 space-y-2">
        {list?.map((m) => (
          <li key={m.property.slug}>
            <button className="w-full rounded-xl px-4 py-3 text-left ring-1 ring-stone-200 hover:bg-brand-50" onClick={() => open(m)}>
              <span className="block font-semibold">{m.property.name}</span>
              <span className="text-xs capitalize text-stone-500">{m.role}</span>
            </button>
          </li>
        ))}
      </ul>
      <button className="mt-5 w-full text-sm text-stone-500 hover:underline" onClick={signOut}>Sign out</button>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-brand-50 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-lg">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">VELTY Hotel</p>
        <div className="mt-1">{children}</div>
      </div>
      <a href="https://veltysolutions.com" className="mt-6 text-xs text-stone-400 hover:underline" rel="noopener">veltysolutions.com</a>
    </div>
  );
}
