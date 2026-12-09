import type { Metadata } from "next";

import { AdminAuthShell } from "@/components/auth/admin-auth-shell";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { BRAND } from "@/lib/brand";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = {
  title: `Reset password — ${BRAND.company}`,
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminForgotPasswordPage() {
  return (
    <AdminAuthShell title="Reset your password" subtitle="We'll email you a link to choose a new one.">
      <ForgotPasswordForm audience="admin" enabled={isSupabaseConfigured()} />
    </AdminAuthShell>
  );
}
