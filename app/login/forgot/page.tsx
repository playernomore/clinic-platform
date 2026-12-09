import type { Metadata } from "next";

import { ClinicAuthCard } from "@/components/auth/clinic-auth-card";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false, follow: false } };

export default function ForgotPasswordPage() {
  return (
    <ClinicAuthCard title="Reset your password" description="We'll email you a link to choose a new one.">
      <ForgotPasswordForm audience="clinic" enabled={isSupabaseConfigured()} />
    </ClinicAuthCard>
  );
}
