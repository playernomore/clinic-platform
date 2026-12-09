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

const inputClass = "border-slate-700 bg-slate-900 text-slate-100 placeholder:text-slate-500";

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
        <form action={enterAdminDemo} className="grid gap-2 rounded-lg border border-teal-500/30 bg-teal-500/10 p-3">
          <input type="hidden" name="next" value={next} />
          <p className="text-sm font-medium text-teal-100">Demo control center</p>
          <p className="text-xs text-slate-400">Demo clinics and leads, kept in memory only.</p>
          <Button type="submit" className="bg-teal-500 text-slate-950 hover:bg-teal-400">
            Enter demo control center
          </Button>
        </form>
      )}
      <form action={formAction} className="grid gap-4">
        <input type="hidden" name="next" value={next} />
        <div className="grid gap-2">
          <Label htmlFor="admin-email" className="text-slate-300">
            Work email
          </Label>
          <Input
            id="admin-email"
            name="email"
            type="email"
            autoComplete="username"
            required
            disabled={!supabaseReady}
            className={inputClass}
          />
        </div>
        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="admin-password" className="text-slate-300">
              Password
            </Label>
            {supabaseReady && (
              <Link href={RESET_PATHS.admin.forgot} className="text-sm text-slate-400 hover:text-slate-200 hover:underline">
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
            className={inputClass}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-400">
            {error}
          </p>
        )}
        <Button
          type="submit"
          disabled={pending || !supabaseReady}
          className="bg-slate-100 text-slate-950 hover:bg-white"
        >
          {pending ? "Signing in…" : "Sign in"}
        </Button>
        {!supabaseReady && (
          <p className="text-xs text-slate-500">
            Staff accounts need Supabase. Until it is connected, use the demo control center.
          </p>
        )}
      </form>
    </div>
  );
}
