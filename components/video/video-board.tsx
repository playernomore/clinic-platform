"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { PhoneOff, Video } from "lucide-react";

import { declineConsultAction, listConsultsAction } from "@/app/app/video/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { StaffConsult } from "@/lib/video/data";
import { REFUND_REASON_LABEL, VIDEO_STATUS_LABEL, formatPeso } from "@/lib/video/rules";

const REFRESH_MS = 10_000;

function minutesSince(iso: string | null, now: number): number | null {
  return iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000)) : null;
}

/** 035: the clinic's video line: who is waiting, who is in a call, and what needs a refund. */
export function VideoBoard({ initial, clinician, owner }: { initial: StaffConsult[]; clinician: boolean; owner: boolean }) {
  const [consults, setConsults] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const timer = window.setInterval(() => {
      void listConsultsAction().then((result) => {
        if (result.ok) setConsults(result.consults);
        setNow(Date.now());
      });
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  const open = consults.filter((c) => c.status === "waiting" || c.status === "in_call");
  const refunds = consults.filter((c) => c.status === "refund_due");
  const done = consults.filter((c) => !["waiting", "in_call", "refund_due"].includes(c.status));

  return (
    <div className="space-y-8">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Waiting and in a call</h2>
        {open.length === 0 ? (
          <p className="text-sm text-muted-foreground">No one is waiting for a video call right now.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {open.map((c) => {
              const waited = minutesSince(c.waiting_since, now);
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{c.full_name}</span>
                      <Badge variant={c.status === "in_call" ? "default" : "outline"}>{VIDEO_STATUS_LABEL[c.status]}</Badge>
                      {c.source === "scheduled" && <Badge variant="secondary">Booked</Badge>}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {[
                        c.doctorName ? `For ${c.doctorName}` : null,
                        c.status === "waiting" && waited != null ? `waiting ${waited} min` : null,
                        c.fee_php != null && c.paid_at ? `paid ${formatPeso(Number(c.fee_php))}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {c.reason && <p className="mt-1 text-sm">Reason: {c.reason}</p>}
                  </div>
                  {clinician && c.appointment_id && (
                    <div className="flex gap-2">
                      <Button asChild size="sm">
                        <Link href={`/app/consult/${c.appointment_id}?video=1`}>
                          <Video aria-hidden /> {c.status === "in_call" ? "Rejoin" : "Start call"}
                        </Link>
                      </Button>
                      {c.status === "waiting" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() => {
                            if (!window.confirm(c.paid_at ? "Decline this patient? The clinic owner will need to refund them." : "Decline this video visit?")) return;
                            startTransition(async () => {
                              const result = await declineConsultAction(c.id);
                              if (!result.ok) setError(result.message);
                              else setConsults((list) => list.map((x) => (x.id === c.id ? { ...x, status: x.paid_at ? "refund_due" : "cancelled" } : x)));
                            });
                          }}
                        >
                          <PhoneOff aria-hidden /> Decline
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {refunds.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Refunds due</h2>
          <p className="text-sm text-muted-foreground">
            These patients paid but were not seen. {owner ? "Refund them from Settings > Video consults." : "The clinic owner refunds them."}
          </p>
          <ul className="divide-y rounded-lg border">
            {refunds.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                <span>
                  <span className="font-medium">{c.full_name}</span> · {c.fee_php != null ? formatPeso(Number(c.fee_php)) : ""} ·{" "}
                  {REFUND_REASON_LABEL[c.refund_reason ?? ""] ?? "Not seen"}
                </span>
                {owner && (
                  <Button asChild size="sm" variant="outline">
                    <Link href="/app/settings/video#refunds">Refund</Link>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {done.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Last 24 hours</h2>
          <ul className="divide-y rounded-lg border">
            {done.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                <span>
                  <span className="font-medium">{c.full_name}</span>
                  {c.doctorName ? ` · ${c.doctorName}` : ""}
                </span>
                <Badge variant="outline">{VIDEO_STATUS_LABEL[c.status]}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
