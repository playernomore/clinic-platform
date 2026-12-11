"use client";

import { useActionState } from "react";
import { DatabaseBackup, Loader2 } from "lucide-react";

import { backupCareNowAction, type BackupNowState } from "@/app/admin/(panel)/health/actions";
import { Button } from "@/components/ui/button";

/** Runs the VELTY Care database backup now (VELTYStudio backs itself up nightly). */
export function BackupNowButton() {
  const [state, action, pending] = useActionState<BackupNowState>(backupCareNowAction, null);
  return (
    <form action={action} className="flex items-center gap-2">
      {state && (
        <span role={state.ok ? "status" : "alert"} className={state.ok ? "text-xs text-emerald-700" : "text-xs text-destructive"}>
          {state.message}
        </span>
      )}
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <DatabaseBackup aria-hidden />} Back up VELTY Care now
      </Button>
    </form>
  );
}
