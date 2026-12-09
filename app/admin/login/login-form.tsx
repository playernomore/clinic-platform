"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LINK_EXPIRED_MESSAGE, RESET_PATHS } from "@/lib/auth/password";
import { adminSignIn, enterAdminDemo, type AdminLoginState } from "./actions";

const initialState: AdminLoginState = { error: null };

export function AdminLoginForm({ supabaseReady, demo }: { supabaseReady: boolean; demo: boolean }) {
  const searchParams = useSearchParams();
  const next = searchParams.get("next") ?? "/admin";
  const denied = searchParams.get("denied") === "1";
  const [state, formAction, pending] = useActionState(adminSignIn, initialState);
  const linkExpired = searchParams.get("error") === "link";
  const error =
    state.error ??
    (denied ? "This account is not a VELTY Solutions staff account." : linkExpired ? LINK_EXPIRED_MESSAGE : null);

  return (
    <div className="grid gap-5">
      {demo && (
        <form action={enterAdminDemo} className="grid gap-2 rounded-md border bg-muted/40 p-3">
          <input type="hidden" name="next" value={next} />
          <p className="text-sm font-medium">Demo control center</p>
          <p className="text-xs text-muted-foreground">Demo clinics and leads, kept in memory only.</p>
          <Button type="submit" variant="outline">
            Enter demo control center
          </Button>
        </form>
      )}
      <form action={formAction} className="grid gap-4">
        <input type="hidden" name="next" value={next} />
        <div className="grid gap-2">
          <Label htmlFor="admin-email">
            Work email
          </Label>
          <Input
            id="admin-email"
            name="email"
            type="email"
            autoComplete="username"
            required
            disabled={!supabaseReady}
          />
        </div>
        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="admin-password">
              Password
            </Label>
            {supabaseReady && (
              <Link href={RESET_PATHS.admin.forgot} className="text-sm text-muted-foreground hover:underline">
                Forgot password?
              </Link>
            )}
          </div>
          <Input
            id="admin-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            disabled={!supabaseReady}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button
          type="submit"
          disabled={pending || !supabaseReady}
        >
          {pending ? "Signing in…" : "Sign in"}
        </Button>
        {!supabaseReady && (
          <p className="text-xs text-muted-foreground">
            Staff accounts need Supabase. Until it is connected, use the demo control center.
          </p>
        )}
      </form>
    </div>
  );
}
