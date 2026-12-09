"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LINK_EXPIRED_MESSAGE, RESET_PATHS } from "@/lib/auth/password";
import { signIn, type LoginState } from "./actions";

const initialState: LoginState = { error: null };

export function LoginForm({ canReset = false }: { canReset?: boolean }) {
  const searchParams = useSearchParams();
  const [state, formAction, pending] = useActionState(signIn, initialState);
  const linkError = searchParams.get("error");
  const error =
    state.error ??
    (linkError === "link"
      ? LINK_EXPIRED_MESSAGE
      : linkError === "signup"
        ? "That confirmation link didn't open here. If you already confirmed your email, sign in below."
        : null);

  return (
    <form action={formAction} className="grid gap-4">
      <input type="hidden" name="next" value={searchParams.get("next") ?? "/app"} />
      <div className="grid gap-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>
      <div className="grid gap-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Password</Label>
          {canReset && (
            <Link href={RESET_PATHS.clinic.forgot} className="text-sm text-muted-foreground hover:underline">
              Forgot password?
            </Link>
          )}
        </div>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
