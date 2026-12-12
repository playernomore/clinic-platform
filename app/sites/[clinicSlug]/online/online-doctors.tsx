"use client";

import { useActionState, useEffect, useState } from "react";
import { Loader2, ShieldCheck, UserRound, Video } from "lucide-react";

import { Turnstile } from "@/components/site/turnstile";
import { CONSENT_POINTS, DOCTORS_POLL_MS, formatPeso, type PublicVideoDoctor, type PublicVideoInfo } from "@/lib/video/rules";
import { cn } from "@/lib/utils";
import { onlineDoctorsAction, requestVideoConsultAction, type RequestState } from "./actions";

export type OnlineDoctorsProps = {
  slug: string;
  clinicName: string;
  bookHref: string;
  initial: PublicVideoInfo;
  turnstileSiteKey: string | null;
  cancelled: boolean;
};

const inputClass =
  "h-11 w-full rounded-md border bg-background px-3 text-base focus-visible:ring-[3px] focus-visible:ring-[var(--clinic-primary)]/30 focus-visible:outline-none aria-[invalid=true]:border-destructive";

/** 035: who is online now, then the short request form, then PayMongo. */
export function OnlineDoctors(props: OnlineDoctorsProps) {
  const [info, setInfo] = useState(props.initial);
  const [picked, setPicked] = useState<PublicVideoDoctor | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [state, formAction, submitting] = useActionState<RequestState, FormData>(requestVideoConsultAction, { status: "idle" });
  // Each Turnstile token works once: remount the widget after every failed submit.
  const [attempt, setAttempt] = useState<{ after: RequestState; n: number }>({ after: state, n: 0 });
  if (attempt.after !== state) setAttempt({ after: state, n: attempt.n + 1 });

  useEffect(() => {
    const timer = window.setInterval(() => {
      void onlineDoctorsAction(props.slug).then(setInfo);
    }, DOCTORS_POLL_MS);
    return () => window.clearInterval(timer);
  }, [props.slug]);

  useEffect(() => {
    if (state.status === "redirect") window.location.assign(state.url);
  }, [state]);

  if (!info.available) {
    return (
      <div className="rounded-lg border bg-background p-6">
        <h2 className="font-semibold">Online consultations are not available right now</h2>
        <p className="mt-1 text-sm text-muted-foreground">Please book a clinic visit instead.</p>
        <a href={props.bookHref} className="mt-4 inline-flex h-10 items-center rounded-md bg-[var(--clinic-primary)] px-4 text-sm font-semibold text-white">
          Book an appointment
        </a>
      </div>
    );
  }

  const fieldErrors = state.status === "error" ? state.fieldErrors : {};
  // A doctor who just went offline drops out of the list; keep the form honest.
  const pickedNow = picked ? info.doctors.find((d) => d.memberId === picked.memberId) : undefined;

  return (
    <div className="space-y-6">
      {props.cancelled && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Payment was not completed, so no consultation was requested. You can try again below.
        </p>
      )}

      <section aria-labelledby="online-now" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="online-now" className="text-lg font-semibold">
            Doctors online now
          </h2>
          <p className="text-sm text-muted-foreground">Fee {formatPeso(info.feePhp)} · paid before the call</p>
        </div>
        {info.doctors.length === 0 ? (
          <div className="rounded-lg border bg-background p-6 text-sm">
            <p className="font-medium">No doctor is online at the moment.</p>
            <p className="mt-1 text-muted-foreground">This list refreshes by itself. You can also book a visit.</p>
            <a href={props.bookHref} className="mt-3 inline-block font-medium text-[var(--clinic-primary)] underline underline-offset-4">
              Book an appointment
            </a>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Doctor">
            {info.doctors.map((doctor) => {
              const selected = picked?.memberId === doctor.memberId;
              return (
                <li key={doctor.memberId}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      setPicked(doctor);
                      setStartedAt((value) => value ?? Date.now());
                    }}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-lg border bg-background p-4 text-left transition-colors hover:border-[var(--clinic-primary)]",
                      selected && "border-[var(--clinic-primary)] ring-2 ring-[var(--clinic-primary)]/30",
                    )}
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--clinic-accent)] text-[var(--clinic-primary)]">
                      <UserRound className="size-5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{doctor.name}</span>
                      {doctor.specialty && <span className="block text-sm text-muted-foreground">{doctor.specialty}</span>}
                      {doctor.prcNumber && <span className="block text-xs text-muted-foreground">PRC No. {doctor.prcNumber}</span>}
                      <span className="mt-2 flex items-center gap-1.5 text-xs font-medium">
                        <span className={cn("size-2 rounded-full", doctor.status === "online" ? "bg-green-600" : "bg-amber-500")} aria-hidden />
                        {doctor.status === "online" ? "Online" : "In a call"}
                        {doctor.waiting > 0 && <span className="font-normal text-muted-foreground">· {doctor.waiting} in line</span>}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {pickedNow && (
        <form action={formAction} className="space-y-4 rounded-lg border bg-background p-4 sm:p-6" noValidate>
          <input type="hidden" name="slug" value={props.slug} />
          <input type="hidden" name="memberId" value={pickedNow.memberId} />
          <input type="hidden" name="startedAt" value={startedAt ?? ""} />
          <div aria-hidden className="pointer-events-none absolute -left-[9999px] h-px w-px overflow-hidden opacity-0">
            <label>
              Website
              <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
            </label>
          </div>

          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Video className="size-5 text-[var(--clinic-primary)]" aria-hidden /> Video consultation with {pickedNow.name}
          </h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm font-medium sm:col-span-2">
              Full name (patient)
              <input name="fullName" autoComplete="name" required className={inputClass} aria-invalid={!!fieldErrors.fullName} />
              {fieldErrors.fullName && <span className="block font-normal text-destructive">{fieldErrors.fullName}</span>}
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              Mobile number
              <input name="mobile" type="tel" inputMode="tel" autoComplete="tel" placeholder="0917 123 4567" required className={inputClass} aria-invalid={!!fieldErrors.mobile} />
              {fieldErrors.mobile && <span className="block font-normal text-destructive">{fieldErrors.mobile}</span>}
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              Birth date
              <input name="birthDate" type="date" required className={inputClass} aria-invalid={!!fieldErrors.birthDate} />
              {fieldErrors.birthDate && <span className="block font-normal text-destructive">{fieldErrors.birthDate}</span>}
            </label>
            <label className="block space-y-1.5 text-sm font-medium sm:col-span-2">
              Reason for consultation <span className="font-normal text-muted-foreground">(optional)</span>
              <textarea name="reason" maxLength={300} rows={2} className={cn(inputClass, "h-auto py-2")} />
            </label>
          </div>

          <div className="rounded-md bg-[var(--clinic-accent)] p-3 text-sm">
            <p className="flex items-center gap-2 font-medium">
              <ShieldCheck className="size-4" aria-hidden /> Before your video consultation
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
              {CONSENT_POINTS.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
            <label className="mt-3 flex items-start gap-2 font-medium">
              <input name="consent" type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--clinic-primary)]" aria-invalid={!!fieldErrors.consent} />
              <span>I have read this and agree to a video consultation with {props.clinicName}.</span>
            </label>
            {fieldErrors.consent && <p className="mt-1 text-destructive">{fieldErrors.consent}</p>}
          </div>

          {props.turnstileSiteKey && <Turnstile key={attempt.n} siteKey={props.turnstileSiteKey} action="booking" />}

          {state.status === "error" && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {state.message}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || state.status === "redirect"}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[var(--clinic-primary)] px-6 font-semibold text-white disabled:opacity-60 sm:w-auto"
          >
            {(submitting || state.status === "redirect") && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Continue to pay {formatPeso(info.feePhp)}
          </button>
          <p className="text-xs text-muted-foreground">
            You pay {props.clinicName} through PayMongo. If no doctor takes your call within the clinic&apos;s waiting time,
            the clinic refunds you.
          </p>
        </form>
      )}
    </div>
  );
}
