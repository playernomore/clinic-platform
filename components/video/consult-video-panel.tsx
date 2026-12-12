"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Copy, Link2, PhoneOff, Video } from "lucide-react";

import { createVideoLinkAction, endCallAction, startCallAction } from "@/app/app/video/actions";
import { VideoCall } from "@/components/video/video-call";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { VIDEO_STATUS_LABEL } from "@/lib/video/rules";
import type { VideoConsultStatus } from "@/types/database";

export type ConsultVideoProps = {
  appointmentId: string;
  consult: { id: string; status: VideoConsultStatus; source: "on_demand" | "scheduled"; paid: boolean } | null;
  /** Opened from the Video page's "Start call". */
  autoStart: boolean;
};

/**
 * 035: video inside the consult screen. The doctor writes notes and the e-Rx
 * on the same page while the call runs. Nothing is recorded.
 */
export function ConsultVideoPanel({ appointmentId, consult: initial, autoStart }: ConsultVideoProps) {
  const [consult, setConsult] = useState(initial);
  const [token, setToken] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const autoTried = useRef(false);

  const start = useCallback(
    (id: string) =>
      startTransition(async () => {
        setMessage(null);
        const result = await startCallAction(id);
        if (!result.ok) return setMessage(result.message);
        setToken(result.authToken);
        setConsult((c) => (c ? { ...c, status: "in_call" } : c));
      }),
    [],
  );

  useEffect(() => {
    if (!autoStart || autoTried.current || !initial || !["waiting", "in_call"].includes(initial.status)) return;
    autoTried.current = true;
    start(initial.id);
  }, [autoStart, initial, start]);

  const end = () =>
    startTransition(async () => {
      if (!consult) return;
      const result = await endCallAction(consult.id);
      if (!result.ok) return setMessage(result.message);
      setToken(null);
      setConsult({ ...consult, status: "completed" });
    });

  const makeLink = () =>
    startTransition(async () => {
      setMessage(null);
      const result = await createVideoLinkAction(appointmentId);
      if (!result.ok) return setMessage(result.message);
      setLink(result.url);
      setConsult({ id: result.consultId, status: "waiting", source: "scheduled", paid: consult?.paid ?? false });
    });

  const live = consult && (consult.status === "waiting" || consult.status === "in_call");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {consult && <Badge variant={consult.status === "in_call" ? "default" : "outline"}>{VIDEO_STATUS_LABEL[consult.status]}</Badge>}
        {consult?.source === "on_demand" && consult.paid && <Badge variant="secondary">Paid online</Badge>}
      </div>

      {token ? (
        <div className="space-y-3">
          <VideoCall authToken={token} />
          <Button variant="destructive" size="sm" onClick={end} disabled={pending}>
            <PhoneOff aria-hidden /> End call for both
          </Button>
          <p className="text-xs text-muted-foreground">
            Not recorded. Write your notes and e-Rx on this page; the patient gets them in their portal.
          </p>
        </div>
      ) : live ? (
        <Button onClick={() => start(consult.id)} disabled={pending}>
          <Video aria-hidden /> {consult.status === "in_call" ? "Rejoin video call" : "Start video call"}
        </Button>
      ) : null}

      {(!consult || consult.source === "scheduled") && !token && (
        <div className="space-y-2 border-t pt-4">
          <p className="text-sm text-muted-foreground">
            Booked teleconsult? Send the patient a private video link (SMS or Messenger). Each new link replaces the last.
          </p>
          <Button variant="outline" size="sm" onClick={makeLink} disabled={pending}>
            <Link2 aria-hidden /> {consult ? "New patient video link" : "Create patient video link"}
          </Button>
          {link && (
            <div className="flex items-center gap-2 rounded-md border bg-muted/40 p-2">
              <code className="min-w-0 flex-1 truncate text-xs">{link}</code>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  void navigator.clipboard.writeText(link).then(() => setCopied(true));
                }}
              >
                <Copy aria-hidden /> {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          )}
        </div>
      )}

      {message && (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      )}
    </div>
  );
}
