import type { Metadata } from "next";

import { AdminAuthShell } from "@/components/auth/admin-auth-shell";
import { NewPasswordForm } from "@/components/auth/new-password-form";
import { BRAND } from "@/lib/brand";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = {
  title: `Set a new password — ${BRAND.company}`,
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminNewPasswordPage() {
  return (
    <AdminAuthShell title="Set a new password" subtitle="Then you go straight to the control center.">
      <NewPasswordForm audience="admin" enabled={isSupabaseConfigured()} />
    </AdminAuthShell>
  );
}
