import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { MailCheck } from "lucide-react";

import { ClinicAuthCard } from "@/components/auth/clinic-auth-card";
import { TRIAL_DAYS } from "@/lib/trial";

export const metadata: Metadata = { title: "Confirm your email" };

export default function CheckEmailPage({ searchParams }: PageProps<"/signup/check-email">) {
  return (
    <ClinicAuthCard title="Check your email" description={`One last step to open your ${TRIAL_DAYS}-day free trial.`}>
      <MailCheck className="size-10 text-primary" aria-hidden />
      <Suspense fallback={<p className="text-sm text-muted-foreground">We sent you a confirmation link.</p>}>
        <Sent searchParams={searchParams} />
      </Suspense>
      <p className="text-sm text-muted-foreground">
        Open the link on this device to go straight to your clinic. Didn&apos;t get it? Check your spam folder, or sign in
        once you&apos;ve confirmed.
      </p>
      <Link href="/login" className="text-center text-sm font-medium hover:underline">
        Go to sign in
      </Link>
    </ClinicAuthCard>
  );
}

async function Sent({ searchParams }: { searchParams: PageProps<"/signup/check-email">["searchParams"] }) {
  const { email } = await searchParams;
  return (
    <p className="text-sm">
      We sent a confirmation link to <strong className="break-all">{typeof email === "string" ? email : "your email"}</strong>.
    </p>
  );
}
