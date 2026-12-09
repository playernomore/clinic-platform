"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  CircleCheck,
  CreditCard,
  FileDown,
  LoaderCircle,
  Lock,
  ShieldCheck,
  Upload,
  Video,
} from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { lookupPortal, type PortalPageView, type PortalVisitView } from "./actions";

type Props = { slug: string; code: string; clinicPhone: string | null; bookHref: string };

const primaryButton =
  "inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[var(--clinic-primary)] px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[var(--clinic-primary)]/90 disabled:opacity-60";
const outlineButton =
  "inline-flex h-10 items-center justify-center gap-2 rounded-md border bg-background px-4 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-60";

const STATUS_TEXT: Record<string, string> = {
  scheduled: "Booked",
  waiting: "Checked in",
  in_consult: "In consult",
  completed: "Done",
  cancelled: "Cancelled",
  no_show: "Missed",
};

const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });

export function PortalForm(props: Props) {
  const [last4, setLast4] = useState("");
  const [view, setView] = useState<PortalPageView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const base = `/p/${props.code}`;
  // On the platform host (no tenant subdomain) the site lives under /sites/<slug>.
  const routeBase = () =>
    typeof window !== "undefined" && window.location.pathname.startsWith("/sites/")
      ? `/sites/${props.slug}${base}`
      : base;

  function refresh(after?: string) {
    startTransition(async () => {
      const result = await lookupPortal({ slug: props.slug, code: props.code, last4 });
      if (result.ok) {
        setView(result.value);
        setError(null);
        if (after) setNotice(after);
      } else {
        setView(null);
        setError(result.message);
        setLocked(!!result.lockedOut);
      }
    });
  }

  function verify(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    refresh();
  }

  async function download(id: string) {
    setBusy(id);
    setError(null);
    try {
      const body = new FormData();
      body.set("last4", last4);
      body.set("recordId", id);
      const response = await fetch(`${routeBase()}/doc`, { method: "POST", body });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { message?: string; lockedOut?: boolean } | null;
        setError(data?.message ?? "The document could not be opened. Please try again.");
        if (data?.lockedOut) setLocked(true);
        return;
      }
      const blob = await response.blob();
      const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "document.pdf";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } finally {
      setBusy(null);
    }
  }

  async function sendProof(visit: PortalVisitView, file: File | undefined) {
    if (!file) return;
    setBusy(`proof-${visit.id}`);
    setError(null);
    setNotice(null);
    try {
      const body = new FormData();
      body.set("last4", last4);
      body.set("appointmentId", visit.id);
      body.set("file", file);
      const response = await fetch(`${routeBase()}/proof`, { method: "POST", body });
      const data = (await response.json().catch(() => null)) as { message?: string; lockedOut?: boolean } | null;
      if (!response.ok) {
        setError(data?.message ?? "The image could not be sent. Please try again.");
        if (data?.lockedOut) setLocked(true);
        return;
      }
      refresh(data?.message ?? "Proof of payment sent.");
    } finally {
      setBusy(null);
    }
  }

  if (!view) {
    return (
      <form onSubmit={verify} className="rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <ShieldCheck className="size-10 text-[var(--clinic-primary)]" aria-hidden />
        <h2 className="mt-3 text-xl font-semibold">Confirm it&apos;s you</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter the last 4 digits of the mobile number the clinic has on file for you.
        </p>
        <div className="mt-5 max-w-[12rem] space-y-1.5">
          <Label htmlFor="last4">Last 4 digits</Label>
          <Input
            id="last4"
            name="last4"
            inputMode="numeric"
            autoComplete="off"
            pattern="\d{4}"
            maxLength={4}
            required
            value={last4}
            disabled={locked}
            onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
            className="h-12 text-center font-mono text-2xl tracking-[0.4em]"
          />
        </div>
        {error && (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={pending || locked || last4.length !== 4} className={cn(primaryButton, "mt-5")}>
          {pending && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
          Continue
        </button>
      </form>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Patient: <span className="font-medium text-foreground">{view.patientInitials}</span>
      </p>
      {notice && (
        <p className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900" role="status">
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          {notice}
        </p>
      )}
      {error && (
        <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      {view.visits.length === 0 && (
        <div className="rounded-2xl border bg-card p-6 text-sm shadow-sm">
          No visits in the last 6 months.{" "}
          <Link href={props.bookHref} className="font-medium text-[var(--clinic-primary)] underline">
            Book a visit
          </Link>
        </div>
      )}

      {view.visits.map((visit) => {
        const waitingForPayment = visit.holdDocuments && !visit.isPaid;
        const canSendProof = waitingForPayment && !["cancelled", "no_show"].includes(visit.status);
        return (
          <section key={visit.id} className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-semibold">
                  {visit.dateLabel} · {visit.timeLabel}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {[visit.doctor ?? "Any available doctor", visit.branch].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {visit.consultType === "teleconsult" && (
                  <span className="rounded-full bg-sky-100 px-2.5 py-1 font-medium text-sky-900">Teleconsult</span>
                )}
                <span className="rounded-full bg-muted px-2.5 py-1 font-medium">{STATUS_TEXT[visit.status] ?? visit.status}</span>
                {visit.isPaid && <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-medium text-emerald-900">Paid</span>}
              </div>
            </div>

            {visit.meetingUrl && (
              <a
                href={visit.meetingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(primaryButton, "mt-4 w-full sm:w-auto")}
              >
                <Video className="size-4" aria-hidden /> Join video consult
              </a>
            )}

            {waitingForPayment && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                <p className="flex items-start gap-2 font-medium">
                  <CreditCard className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {visit.amountDuePhp != null ? `Amount due: ${peso.format(visit.amountDuePhp)}. ` : ""}
                  Your documents open once the clinic confirms your payment.
                </p>
                {visit.paymentProofSent && (
                  <p className="mt-1 pl-6">We received your proof of payment. The clinic will check it soon.</p>
                )}
                {canSendProof && (
                  <label className={cn(outlineButton, "mt-3 cursor-pointer")}>
                    {busy === `proof-${visit.id}` ? (
                      <LoaderCircle className="size-4 animate-spin" aria-hidden />
                    ) : (
                      <Upload className="size-4" aria-hidden />
                    )}
                    {visit.paymentProofSent ? "Send a new screenshot" : "Upload proof of payment"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      className="sr-only"
                      disabled={!!busy || locked}
                      onChange={(e) => {
                        void sendProof(visit, e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
              </div>
            )}

            {visit.documents.length > 0 && (
              <ul className="mt-4 divide-y rounded-xl border">
                {visit.documents.map((doc) => (
                  <li key={doc.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <span>
                      <span className="font-medium">{doc.label}</span>
                      <span className="text-muted-foreground"> · {doc.dateLabel}</span>
                    </span>
                    {doc.locked ? (
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <Lock className="size-4" aria-hidden /> Locked
                      </span>
                    ) : (
                      <button
                        type="button"
                        className={outlineButton}
                        disabled={!!busy || locked}
                        onClick={() => void download(doc.id)}
                      >
                        {busy === doc.id ? (
                          <LoaderCircle className="size-4 animate-spin" aria-hidden />
                        ) : (
                          <FileDown className="size-4" aria-hidden />
                        )}
                        Download PDF
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <p className="text-xs text-muted-foreground">
        Questions about a document? {props.clinicPhone ? `Call the clinic at ${props.clinicPhone}.` : "Contact the clinic."}
      </p>
    </div>
  );
}
