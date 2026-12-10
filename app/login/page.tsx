import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isDemoSignInEnabled, isDemoStaffEnabled } from "@/lib/staff/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { DemoEntry } from "./demo-entry";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Clinic staff login" };

export default function LoginPage() {
  const configured = isSupabaseConfigured();
  const demoMode = isDemoStaffEnabled() ? "memory" : isDemoSignInEnabled() ? "hosted" : null;

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">Clinic staff login</CardTitle>
          <CardDescription>For clinic owners, doctors, assistants and staff.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {!configured && (
            <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
              Supabase is not configured yet. Add the keys from <code>.env.example</code> to{" "}
              <code>.env.local</code> to enable sign-in.
            </p>
          )}
          <Suspense fallback={<div className="h-48" />}>
            {demoMode && <DemoEntry mode={demoMode} />}
            <LoginForm canReset={configured} />
          </Suspense>
          {(configured || demoMode === "memory") && (
            <p className="text-center text-sm text-muted-foreground">
              New clinic?{" "}
              <Link href="/signup" className="font-medium text-foreground hover:underline">
                Start a 14-day free trial
              </Link>
            </p>
          )}
          <Link href="/" className="text-center text-sm text-muted-foreground hover:underline">
            Back to home
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
