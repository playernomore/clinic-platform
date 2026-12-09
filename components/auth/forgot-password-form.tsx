"use client";

import { useActionState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPasswordReset, type ForgotState } from "@/lib/auth/actions";
import { RESET_PATHS, type ResetAudience } from "@/lib/auth/password";

const initialState: ForgotState = { sent: false, error: null };

/** "Forgot password?" form for the clinic and VELTY staff logins. */
export function ForgotPasswordForm({ audience, enabled }: { audience: ResetAudience; enabled: boolean }) {
  const [state, formAction, pending] = useActionState(requestPasswordReset.bind(null, audience), initialState);
  const back = (
    <Link
      href={RESET_PATHS[audience].login}
      className={"text-center text-sm hover:underline text-muted-foreground"}
    >
      Back to sign in
    </Link>
  );

  if (!enabled) {
    return (
      <div className="grid gap-4">
        <p className={"text-sm text-muted-foreground"}>
          Password reset is not available in the demo.
        </p>
        {back}
      </div>
    );
  }

  if (state.sent) {
    return (
      <div className="grid gap-4" role="status">
        <p className={"text-sm text-foreground"}>
          If that email has an account, we sent it a link to set a new password. Check your inbox and spam
          folder. The link works once and expires in 1 hour.
        </p>
        <p className={"text-xs text-muted-foreground"}>
          Open the link in this same browser.
        </p>
        {back}
      </div>
    );
  }

  return (
    <form action={formAction} className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="reset-email" >
          {audience === "admin" ? "Work email" : "Email"}
        </Label>
        <Input
          id="reset-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          
        />
      </div>
      {state.error && (
        <p role="alert" className={"text-sm text-destructive"}>
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} >
        {pending ? "Sending…" : "Email me a reset link"}
      </Button>
      {back}
    </form>
  );
}
