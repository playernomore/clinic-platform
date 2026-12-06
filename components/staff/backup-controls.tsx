"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CloudUpload, Loader2, Unplug } from "lucide-react";

import { backupNowAction, disconnectDriveAction } from "@/app/app/settings/backup/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function BackupControls() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [running, setRunning] = useState<"backup" | "disconnect" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  function run(kind: "backup" | "disconnect") {
    setMessage(null);
    setRunning(kind);
    startTransition(async () => {
      const result = kind === "backup" ? await backupNowAction() : await disconnectDriveAction();
      setMessage({ ok: result.ok, text: result.message });
      setRunning(null);
      setConfirming(false);
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => run("backup")} disabled={pending}>
          {running === "backup" ? <Loader2 className="animate-spin" aria-hidden /> : <CloudUpload aria-hidden />}
          Back up now
        </Button>
        {confirming ? (
          <>
            <Button variant="destructive" onClick={() => run("disconnect")} disabled={pending}>
              {running === "disconnect" ? <Loader2 className="animate-spin" aria-hidden /> : <Unplug aria-hidden />}
              Yes, disconnect
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={pending}>
              Keep connected
            </Button>
          </>
        ) : (
          <Button variant="outline" onClick={() => setConfirming(true)} disabled={pending}>
            <Unplug aria-hidden /> Disconnect
          </Button>
        )}
      </div>
      <p aria-live="polite" className={cn("text-sm", message?.ok === false ? "text-destructive" : "text-emerald-700")}>
        {message?.text}
      </p>
    </div>
  );
}
