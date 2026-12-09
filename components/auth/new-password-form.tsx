"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updatePassword, type NewPasswordState } from "@/lib/auth/actions";
import { LINK_EXPIRED_MESSAGE, MIN_PASSWORD_LENGTH, RESET_PATHS, type ResetAudience } from "@/lib/auth/password";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const initialState: NewPasswordState = { error: null };

type LinkStatus = "checking" | "ok" | "expired";

/**
 * "Set a new password". Reset links arrive already signed in (/auth/confirm).
 * Invite links from older email templates carry the session in the #fragment,
 * which only the browser can read: pick it up here, then clear it from the URL.
 */
export function NewPasswordForm({ audience, enabled }: { audience: ResetAudience; enabled: boolean }) {
  const [state, formAction, pending] = useActionState(updatePassword.bind(null, audience), initialState);
  const [status, setStatus] = useState<LinkStatus>(enabled ? "checking" : "expired");
  const dark = audience === "admin";

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const hash = new URLSearchParams(window.location.hash.slice(1));
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
      let ok = false;
      if (hash.get("error") || hash.get("error_code")) {
        ok = false;
      } else if (hash.get("access_token") && hash.get("refresh_token")) {
        const { error } = await supabase.auth.setSession({
          access_token: hash.get("access_token")!,
          refresh_token: hash.get("refresh_token")!,
        });
        ok = !error;
      } else {
        const { data } = await supabase.auth.getClaims();
        ok = Boolean(data?.claims?.sub);
      }
      if (!cancelled) setStatus(ok ? "ok" : "expired");
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const muted = dark ? "text-slate-400" : "text-muted-foreground";

  if (status === "checking") return <p className={cn("text-sm", muted)}>Checking your link…</p>;

  if (status === "expired") {
    return (
      <div className="grid gap-4">
        <p role="alert" className={cn("text-sm", dark ? "text-red-400" : "text-destructive")}>
          {enabled ? LINK_EXPIRED_MESSAGE : "Password reset is not available in the demo."}
        </p>
        <Link href={RESET_PATHS[audience].forgot} className={cn("text-sm hover:underline", muted)}>
          Request a new link
        </Link>
      </div>
    );
  }

  const inputClass = cn(dark && "border-slate-700 bg-slate-900 text-slate-100");
  return (
    <form action={formAction} className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="new-password" className={cn(dark && "text-slate-300")}>
          New password
        </Label>
        <Input
          id="new-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          required
          className={inputClass}
        />
        <p className={cn("text-xs", muted)}>At least {MIN_PASSWORD_LENGTH} characters.</p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="confirm-password" className={cn(dark && "text-slate-300")}>
          Type it again
        </Label>
        <Input
          id="confirm-password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          required
          className={inputClass}
        />
      </div>
      {state.error && (
        <p role="alert" className={cn("text-sm", dark ? "text-red-400" : "text-destructive")}>
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} className={cn(dark && "bg-slate-100 text-slate-950 hover:bg-white")}>
        {pending ? "Saving…" : "Save new password"}
      </Button>
    </form>
  );
}
