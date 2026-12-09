import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AdminAuthShell } from "@/components/auth/admin-auth-shell";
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
    <AdminAuthShell title="Staff sign-in" subtitle={`Control center for the ${BRAND.company} team.`}>
      <Suspense fallback={<div className="h-56" />}>
        <AlreadySignedIn />
        <AdminLoginForm supabaseReady={supabaseReady} demo={demo} />
      </Suspense>
    </AdminAuthShell>
  );
}

/** A VELTY admin who is already signed in (Supabase) goes straight to the control center. */
async function AlreadySignedIn() {
  if (await getPlatformAdmin()) redirect("/admin");
  return null;
}
