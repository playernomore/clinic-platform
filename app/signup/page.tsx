import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BRAND } from "@/lib/brand";
import { trialSignupHref } from "@/lib/demo/trial-link";
import { turnstileSiteKey } from "@/lib/security/turnstile";
import { isDemoStaffEnabled } from "@/lib/staff/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getRootDomain } from "@/lib/tenant";
import { TRIAL_DAYS } from "@/lib/trial";
import type { PlanTier } from "@/types/database";

import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: `Start a free trial · ${BRAND.product}` };

export default function SignupPage({ searchParams }: PageProps<"/signup">) {
  const open = isSupabaseConfigured() || isDemoStaffEnabled();
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6 sm:py-16">
      <Card className="w-full max-w-xl">
        <CardHeader>
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{BRAND.product}</p>
          <CardTitle className="text-xl">Start your {TRIAL_DAYS}-day free trial</CardTitle>
          <CardDescription>
            Your clinic website, online booking, live queue and patient charts, ready in a minute. No credit card.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {open ? (
            <Suspense fallback={<div className="h-[40rem]" />}>
              <Form searchParams={searchParams} />
            </Suspense>
          ) : (
            <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
              Sign-up is not open on this site yet. <Link href="/#book-demo" className="underline underline-offset-4">Book a demo</Link>{" "}
              instead.
            </p>
          )}
          {!isSupabaseConfigured() && open && (
            <p className="rounded-md bg-muted/60 p-3 text-xs text-muted-foreground">
              Demo site: your trial clinic is kept in memory only and no email is sent. It resets when the demo restarts.{" "}
              <a href={trialSignupHref()} className="font-medium text-foreground underline underline-offset-4">
                Start your real free trial
              </a>{" "}
              to keep your clinic.
            </p>
          )}
          <p className="text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-foreground hover:underline">
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}

async function Form({ searchParams }: { searchParams: PageProps<"/signup">["searchParams"] }) {
  const params = await searchParams;
  const pkg = typeof params.package === "string" ? params.package.toUpperCase() : "";
  const initialTier: PlanTier = pkg === "A" || pkg === "C" ? pkg : "B";
  return <SignupForm turnstileSiteKey={turnstileSiteKey()} rootDomain={getRootDomain()} initialTier={initialTier} />;
}
