import type { Metadata } from "next";

import { ClinicAuthCard } from "@/components/auth/clinic-auth-card";
import { NewPasswordForm } from "@/components/auth/new-password-form";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Set a new password", robots: { index: false, follow: false } };

export default function NewPasswordPage() {
  return (
    <ClinicAuthCard title="Set a new password" description="Choose the password you'll sign in with from now on.">
      <NewPasswordForm audience="clinic" enabled={isSupabaseConfigured()} />
    </ClinicAuthCard>
  );
}
