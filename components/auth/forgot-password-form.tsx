"use client";

import { useActionState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPasswordReset, type ForgotState } from "@/lib/auth/actions";
import { RESET_PATHS, type ResetAudience } from "@/lib/auth/password";
import { cn } from "@/lib/utils";

const initialState: ForgotState = { sent: false, error: null };

/** "Forgot password?" form, in the clinic look or the VELTY staff (dark) look. */
export function ForgotPasswordForm({ audience, enabled }: { audience: ResetAudience; enabled: boolean }) {
  const [state, formAction, pending] = useActionState(requestPasswordReset.bind(null, audience), initialState);
  const dark = audience === "admin";
  const back = (
    <Link
      href={RESET_PATHS[audience].login}
      className={cn("text-center text-sm hover:underline", dark ? "text-slate-400" : "text-muted-foreground")}
    >
      Back to sign in
    </Link>
  );

  if (!enabled) {
    return (
      <div className="grid gap-4">
        <p className={cn("text-sm", dark ? "text-slate-400" : "text-muted-foreground")}>
          Password reset is not available in the demo.
        </p>
        {back}
      </div>
    );
  }

  if (state.sent) {
    return (
      <div className="grid gap-4" role="status">
        <p className={cn("text-sm", dark ? "text-slate-200" : "text-foreground")}>
          If that email has an account, we sent it a link to set a new password. Check your inbox and spam
          folder. The link works once and expires in 1 hour.
        </p>
        <p className={cn("text-xs", dark ? "text-slate-500" : "text-muted-foreground")}>
          Open the link in this same browser.
        </p>
        {back}
      </div>
    );
  }

  return (
    <form action={formAction} className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="reset-email" className={cn(dark && "text-slate-300")}>
          {dark ? "Work email" : "Email"}
        </Label>
        <Input
          id="reset-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          className={cn(dark && "border-slate-700 bg-slate-900 text-slate-100")}
        />
      </div>
      {state.error && (
        <p role="alert" className={cn("text-sm", dark ? "text-red-400" : "text-destructive")}>
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} className={cn(dark && "bg-slate-100 text-slate-950 hover:bg-white")}>
        {pending ? "Sending…" : "Send reset link"}
      </Button>
      {back}
    </form>
  );
}
