import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AdminAuthShell } from "@/components/auth/admin-auth-shell";
import { getPlatformAdmin } from "@/lib/admin/auth";
import { clinicAppHref } from "@/lib/control-panel";
import { BRAND } from "@/lib/brand";
import { isDemoStaffEnabled } from "@/lib/staff/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { AdminLoginForm } from "./login-form";

/**
 * VELTY Solutions staff sign-in for the control center. Separate from the
 * clinic /login, never linked from clinic-facing pages, kept out of search.
 */
export const metadata: Metadata = {
  title: `VELTY team login — ${BRAND.company}`,
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminLoginPage() {
  const supabaseReady = isSupabaseConfigured();
  const demo = isDemoStaffEnabled();

  return (
    <AdminAuthShell
      title="VELTY team login"
      subtitle={`For ${BRAND.company} employees only. Not for clinics.`}
    >
      <Suspense fallback={<div className="h-56" />}>
        <AlreadySignedIn />
        <AdminLoginForm supabaseReady={supabaseReady} demo={demo} />
      </Suspense>
      <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">
        Clinic owner, doctor, assistant or staff?{" "}
        <Link href={clinicAppHref("/login")} className="font-medium text-foreground hover:underline">
          Use the clinic login
        </Link>
      </p>
    </AdminAuthShell>
  );
}

/** A VELTY admin who is already signed in (Supabase) goes straight to the control center. */
async function AlreadySignedIn() {
  if (await getPlatformAdmin()) redirect("/admin");
  return null;
}
