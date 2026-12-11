"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";

import { requestPlanUpgradeAction, type UpgradeRequestState } from "@/app/app/subscription/upgrade-actions";
import { Button } from "@/components/ui/button";
import type { PlanTier } from "@/types/database";

export function UpgradeRequest({ tier, planName }: { tier: PlanTier; planName: string }) {
  const [state, action, pending] = useActionState<UpgradeRequestState, FormData>(requestPlanUpgradeAction, { status: "idle" });
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="tier" value={tier} />
      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
        Upgrade to {planName}
      </Button>
      <p className="text-xs text-muted-foreground">
        We confirm by email within one business day. Your new limits apply as soon as we switch you over.
      </p>
      {state.status === "error" && (
        <p aria-live="polite" className="text-sm text-destructive">
          {state.message}
        </p>
      )}
    </form>
  );
}
