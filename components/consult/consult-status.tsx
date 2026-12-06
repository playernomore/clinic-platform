"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play, RotateCcw, Undo2 } from "lucide-react";

import { consultStatusAction } from "@/app/app/consult/[appointmentId]/actions";
import { Button } from "@/components/ui/button";
import { queueErrorMessage } from "@/lib/queue/rules";
import type { AppointmentStatus } from "@/types/database";

/** Start / send back / reopen from the consult screen (complete is on the note form). */
export function ConsultStatusButtons({ appointmentId, status }: { appointmentId: string; status: AppointmentStatus }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function move(to: "in_consult" | "waiting" | "completed") {
    setError(null);
    startTransition(async () => {
      const result = await consultStatusAction(appointmentId, to);
      if (!result.ok) setError(queueErrorMessage(result.reason ?? "unknown"));
      router.refresh();
    });
  }

  const icon = (Icon: typeof Play) => (pending ? <Loader2 className="animate-spin" aria-hidden /> : <Icon aria-hidden />);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "waiting" && (
        <Button size="sm" disabled={pending} onClick={() => move("in_consult")}>
          {icon(Play)} Start consult
        </Button>
      )}
      {status === "in_consult" && (
        <>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => move("completed")}>
            Complete without note
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => move("waiting")}>
            {icon(Undo2)} Send back to waiting
          </Button>
        </>
      )}
      {status === "completed" && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => move("in_consult")}>
          {icon(RotateCcw)} Reopen consult
        </Button>
      )}
      {error && <p className="w-full text-sm text-destructive">{error}</p>}
    </div>
  );
}
