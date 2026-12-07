import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";

import { getPlatformAdmin } from "@/lib/admin/auth";
import { BRAND } from "@/lib/brand";
import { isDemoStaffEnabled } from "@/lib/staff/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { AdminLoginForm } from "./login-form";

/**
 * VELTY Solutions staff sign-in for the control center. Separate from the
 * clinic /login, never linked from clinic-facing pages, kept out of search.
 */
export const metadata: Metadata = {
  title: `Staff sign-in — ${BRAND.company}`,
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminLoginPage() {
  const supabaseReady = isSupabaseConfigured();
  const demo = isDemoStaffEnabled();

  return (
    <main className="flex flex-1 items-center justify-center bg-slate-950 px-6 py-16 pb-32 text-slate-100">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-teal-500/15 text-teal-300 ring-1 ring-teal-400/30">
            <ShieldCheck aria-hidden className="size-6" />
          </span>
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] text-teal-300 uppercase">{BRAND.company}</p>
            <h1 className="mt-1 text-2xl font-semibold">Staff sign-in</h1>
            <p className="mt-1 text-sm text-slate-400">Control center for the {BRAND.company} team.</p>
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 shadow-2xl">
          <Suspense fallback={<div className="h-56" />}>
            <AlreadySignedIn />
            <AdminLoginForm supabaseReady={supabaseReady} demo={demo} />
          </Suspense>
        </div>
        <p className="mt-6 text-center text-xs text-slate-500">
          Authorized {BRAND.company} staff only.
        </p>
      </div>
    </main>
  );
}

/** A VELTY admin who is already signed in (Supabase) goes straight to the control center. */
async function AlreadySignedIn() {
  if (await getPlatformAdmin()) redirect("/admin");
  return null;
}
