"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Video, VideoOff } from "lucide-react";

import { setPresenceAction } from "@/app/app/video/actions";
import { Button } from "@/components/ui/button";
import { HEARTBEAT_MS, PRESENCE_LABEL } from "@/lib/video/rules";
import { cn } from "@/lib/utils";
import type { PresenceStatus } from "@/types/database";

/**
 * 035: the doctor's Online / Offline switch in the app header. While online,
 * this tab sends a heartbeat every 30 seconds; close the tab or lose the
 * connection and patients stop seeing the doctor within 90 seconds.
 * "In a call" (busy) is set by the call itself.
 */
export function PresenceToggle({ initial, blocked }: { initial: PresenceStatus; blocked: "prc_required" | null }) {
  const [status, setStatus] = useState<PresenceStatus>(initial);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (status === "offline") return;
    const beat = () => {
      void setPresenceAction("online").then((result) => {
        if (result.ok) setStatus(result.status);
        else {
          setStatus("offline");
          setMessage(result.message);
        }
      });
    };
    const timer = window.setInterval(beat, HEARTBEAT_MS);
    return () => window.clearInterval(timer);
  }, [status]);

  if (blocked === "prc_required") {
    return (
      <Button asChild variant="outline" size="sm" title="Add your PRC number to take video consultations">
        <Link href="/app/settings/documents">
          <VideoOff aria-hidden /> Add PRC to go online
        </Link>
      </Button>
    );
  }

  const online = status !== "offline";
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant={online ? "default" : "outline"}
        disabled={pending}
        aria-pressed={online}
        title={online ? "Patients can see you and request a video call. Click to go offline." : "Let patients see you're available for a video call"}
        onClick={() =>
          startTransition(async () => {
            setMessage(null);
            const result = await setPresenceAction(online ? "offline" : "online");
            if (result.ok) setStatus(result.status);
            else setMessage(result.message);
          })
        }
        className={cn(online && status === "busy" && "bg-amber-600 hover:bg-amber-600/90")}
      >
        {online ? <Video aria-hidden /> : <VideoOff aria-hidden />}
        {online ? PRESENCE_LABEL[status] : "Go online"}
      </Button>
      {message && (
        <span role="alert" className="max-w-56 text-xs text-destructive">
          {message}
        </span>
      )}
    </div>
  );
}
