"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, Link2, LoaderCircle } from "lucide-react";

import {
  issuePortalLinkAction,
  revokePortalLinkAction,
  saveTeleconsultAction,
  setPaidAction,
  type PortalActionState,
} from "@/app/app/consult/[appointmentId]/portal-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = {
  appointmentId: string;
  consultType: "in_person" | "teleconsult";
  meetingUrl: string | null;
  holdDocuments: boolean;
  isPaid: boolean;
  hasProof: boolean;
};

function Feedback({ state }: { state: PortalActionState | null }) {
  if (!state) return null;
  return (
    <p className={state.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"} role={state.ok ? "status" : "alert"}>
      {state.message}
    </p>
  );
}

/** Teleconsult link, hold-until-paid and Mark paid for one visit. */
export function VisitPortalCard(props: Props) {
  const router = useRouter();
  const [consultType, setConsultType] = useState(props.consultType);
  const [meetingUrl, setMeetingUrl] = useState(props.meetingUrl ?? "");
  const [hold, setHold] = useState(props.holdDocuments);
  const [state, setState] = useState<PortalActionState | null>(null);
  const [pending, startTransition] = useTransition();

  function save(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const result = await saveTeleconsultAction({ appointmentId: props.appointmentId, consultType, meetingUrl, holdDocuments: hold });
      setState(result);
      if (result.ok) router.refresh();
    });
  }

  function markPaid(paid: boolean) {
    startTransition(async () => {
      const result = await setPaidAction({ appointmentId: props.appointmentId, paid });
      setState(result);
      if (result.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <form onSubmit={save} className="space-y-3">
        <fieldset className="flex flex-wrap gap-4 text-sm">
          <legend className="sr-only">Consult type</legend>
          {(["in_person", "teleconsult"] as const).map((type) => (
            <label key={type} className="inline-flex items-center gap-2">
              <input type="radio" name="consultType" checked={consultType === type} onChange={() => setConsultType(type)} />
              {type === "in_person" ? "In person" : "Teleconsult"}
            </label>
          ))}
        </fieldset>
        {consultType === "teleconsult" && (
          <div className="space-y-1.5">
            <Label htmlFor="meeting-url">Meeting link (Google Meet, Zoom…)</Label>
            <Input
              id="meeting-url"
              type="url"
              inputMode="url"
              placeholder="https://meet.google.com/abc-defg-hij"
              value={meetingUrl}
              onChange={(e) => setMeetingUrl(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">The patient sees a Join button in their portal until the visit is done.</p>
          </div>
        )}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={hold} onChange={(e) => setHold(e.target.checked)} />
          <span>
            Hold e-Rx, lab requests and certificates until paid
            <span className="block text-xs text-muted-foreground">The patient sees them as locked in the portal.</span>
          </span>
        </label>
        <Button type="submit" size="sm" disabled={pending}>
          {pending && <LoaderCircle className="animate-spin" aria-hidden />} Save visit settings
        </Button>
      </form>

      <div className="flex flex-wrap items-center gap-2 border-t pt-4 text-sm">
        <span className={props.isPaid ? "font-medium text-emerald-700" : "font-medium text-amber-700"}>
          {props.isPaid ? "Paid" : "Not paid yet"}
        </span>
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => markPaid(!props.isPaid)}>
          {props.isPaid ? "Mark unpaid" : "Mark paid"}
        </Button>
        {props.hasProof && (
          <Button variant="ghost" size="sm" asChild>
            <a href={`/api/appointments/${props.appointmentId}/payment-proof`} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden /> View proof of payment
            </a>
          </Button>
        )}
      </div>
      <Feedback state={state} />
    </div>
  );
}

/** Creates (or turns off) the patient's portal link. The link is shown once. */
export function PortalLinkControls({ patientId, hasMobile }: { patientId: string; hasMobile: boolean }) {
  const [state, setState] = useState<PortalActionState | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  function create() {
    setCopied(false);
    startTransition(async () => {
      const result = await issuePortalLinkAction({ patientId });
      // Without a root domain (local dev) the link is a path: make it a full URL to send.
      if (result.url?.startsWith("/")) result.url = `${window.location.origin}${result.url}`;
      setState(result);
    });
  }
  function revoke() {
    startTransition(async () => setState(await revokePortalLinkAction({ patientId })));
  }

  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">
        The patient opens their visits, teleconsult link and released documents with this link plus the last 4 digits
        of their mobile number. Creating a new link turns off the old one.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={pending || !hasMobile} onClick={create}>
          {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : <Link2 aria-hidden />} Create portal link
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={revoke}>
          Turn off link
        </Button>
      </div>
      {!hasMobile && <p className="text-xs text-amber-700">Add the patient&apos;s mobile number first.</p>}
      {state?.url && (
        <div className="flex items-center gap-2 rounded-md border bg-muted/40 p-2">
          <code className="min-w-0 flex-1 truncate text-xs">{state.url}</code>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={async () => {
              await navigator.clipboard.writeText(state.url!);
              setCopied(true);
            }}
          >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      )}
      {state?.url && <p className="text-xs text-muted-foreground">Send it to the patient now. It is not shown again.</p>}
      <Feedback state={state?.url ? null : state} />
    </div>
  );
}

