"use client";

import { useActionState, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { CalendarCheck, CircleCheck, Info, LoaderCircle, Mail, MapPin, MessageSquareText, RefreshCw } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Turnstile } from "@/components/site/turnstile";
import type { BookableDate } from "@/lib/booking/slots";
import { formatSlot } from "@/lib/booking/slots";
import { cn } from "@/lib/utils";
import { getAvailableSlots, submitBooking, type BookingState } from "./actions";

export type BookingFormProps = {
  slug: string;
  clinicName: string;
  homeHref: string;
  /** "/m" on the clinic's own host, "/sites/<slug>/m" on the platform host. */
  manageBase: string;
  branches: { id: string; name: string; address: string }[];
  doctors: { id: string; name: string; title: string; branches: string[] }[];
  hmos: string[];
  /** Bookable dates per branch id ("" when the clinic has no branches configured). */
  datesByBranch: Record<string, BookableDate[]>;
  initialBranchId: string | null;
  initialDoctorId: string | null;
  demo: boolean;
  /** Cloudflare Turnstile site key, or null when bot checks run without it. */
  turnstileSiteKey: string | null;
  /** Clinic has the paid SMS confirmation add-on. Email confirmations are always free. */
  smsConfirmations: boolean;
};

const ANY_DOCTOR = "any";

type SlotsState =
  | { status: "idle" | "loading" }
  | { status: "ready"; slots: string[]; fullMessage: string | null }
  | { status: "error"; message: string };

export function BookingForm(props: BookingFormProps) {
  const { branches, doctors, datesByBranch } = props;
  const multiBranch = branches.length > 1;

  const [branchId, setBranchId] = useState<string | null>(
    multiBranch ? props.initialBranchId : (branches[0]?.id ?? null),
  );
  const branchDoctors = doctors.filter(
    (doctor) => !branchId || !doctor.branches.length || doctor.branches.includes(branchId),
  );
  const chooseDoctor = branchDoctors.length > 1;
  const [doctorId, setDoctorId] = useState<string | null>(props.initialDoctorId ?? (chooseDoctor ? null : ANY_DOCTOR));
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [slots, setSlots] = useState<SlotsState>({ status: "idle" });
  const [, startLoading] = useTransition();
  const requestId = useRef(0);

  const [details, setDetails] = useState({ fullName: "", mobile: "", email: "", birthDate: "", hmo: "", consent: false });
  const [state, formAction, submitting] = useActionState<BookingState, FormData>(submitBooking, { status: "idle" });

  // When the details step first opened (bots submit instantly).
  const [startedAt, setStartedAt] = useState<number | null>(null);
  // Each Turnstile token works once: remount the widget after every failed submit.
  const [attempt, setAttempt] = useState<{ after: BookingState; n: number }>({ after: state, n: 0 });
  if (attempt.after !== state) setAttempt({ after: state, n: attempt.n + 1 });

  const branchReady = !multiBranch || branchId !== null;
  const doctorReady = branchReady && (!chooseDoctor || doctorId !== null);
  const dates = branchReady ? (datesByBranch[branchId ?? ""] ?? datesByBranch[""] ?? []) : [];
  // Hide a field's error as soon as the patient edits that field.
  const [edited, setEdited] = useState<{ after: BookingState; fields: string[] }>({ after: state, fields: [] });
  const fieldErrors = Object.fromEntries(
    Object.entries(state.status === "error" ? state.fieldErrors : {}).filter(
      ([key]) => !(edited.after === state && edited.fields.includes(key)),
    ),
  ) as Extract<BookingState, { status: "error" }>["fieldErrors"];

  function markEdited(keys: string[]) {
    setEdited((prev) => ({ after: state, fields: prev.after === state ? [...prev.fields, ...keys] : keys }));
  }

  function updateDetails(patch: Partial<typeof details>) {
    setDetails({ ...details, ...patch });
    markEdited(Object.keys(patch));
  }

  function loadSlots(nextDate: string, nextBranch = branchId, nextDoctor = doctorId) {
    const id = ++requestId.current;
    setSlots({ status: "loading" });
    startLoading(async () => {
      const result = await getAvailableSlots({
        slug: props.slug,
        branchId: nextBranch,
        doctorId: nextDoctor === ANY_DOCTOR ? null : nextDoctor,
        date: nextDate,
      });
      if (id !== requestId.current) return; // a newer request superseded this one
      setSlots(
        result.ok
          ? { status: "ready", slots: result.slots, fullMessage: result.fullMessage }
          : { status: "error", message: result.message },
      );
    });
  }

  function resetSchedule() {
    requestId.current++;
    setDate(null);
    setTime(null);
    setSlots({ status: "idle" });
  }

  function pickBranch(id: string) {
    setBranchId(id);
    const stillWorksHere = doctors.find(
      (doctor) => doctor.id === doctorId && (!doctor.branches.length || doctor.branches.includes(id)),
    );
    if (!stillWorksHere) {
      const atBranch = doctors.filter((doctor) => !doctor.branches.length || doctor.branches.includes(id));
      setDoctorId(atBranch.length > 1 ? null : ANY_DOCTOR);
    }
    resetSchedule();
  }

  function pickDoctor(id: string) {
    setDoctorId(id);
    if (date) {
      setTime(null);
      loadSlots(date, branchId, id);
    }
  }

  function pickDate(value: string) {
    setDate(value);
    setTime(null);
    loadSlots(value);
  }

  if (state.status === "success") {
    return <Confirmation state={state} clinicName={props.clinicName} homeHref={props.homeHref} manageBase={props.manageBase} />;
  }

  const branch = branches.find((item) => item.id === branchId);
  const doctor = doctors.find((item) => item.id === doctorId);
  let step = 0;

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="slug" value={props.slug} />
      <input type="hidden" name="branchId" value={branchId ?? ""} />
      <input type="hidden" name="doctorId" value={doctorId === ANY_DOCTOR ? "" : (doctorId ?? "")} />
      <input type="hidden" name="date" value={date ?? ""} />
      <input type="hidden" name="time" value={time ?? ""} />
      <input type="hidden" name="startedAt" value={startedAt ?? ""} />
      {/* Honeypot: hidden from people and screen readers; bots tend to fill every field. */}
      <div aria-hidden className="pointer-events-none absolute -left-[9999px] h-px w-px overflow-hidden opacity-0">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>

      {props.demo && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          Demo mode: available times are simulated and bookings are not saved.
        </p>
      )}

      {multiBranch && (
        <Step number={++step} title="Choose a branch" done={branchReady} summary={branch?.name}>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Branch">
            {branches.map((item) => (
              <Choice key={item.id} selected={item.id === branchId} onSelect={() => pickBranch(item.id)}>
                <span className="font-semibold">{item.name}</span>
                <span className="flex items-start gap-1 text-xs text-muted-foreground">
                  <MapPin className="mt-0.5 size-3 shrink-0" aria-hidden /> {item.address}
                </span>
              </Choice>
            ))}
          </div>
        </Step>
      )}

      {chooseDoctor && branchReady && (
        <Step
          number={++step}
          title="Choose a doctor"
          done={doctorReady}
          summary={doctorId === ANY_DOCTOR ? "Any available doctor" : doctor?.name}
        >
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Doctor">
            <Choice selected={doctorId === ANY_DOCTOR} onSelect={() => pickDoctor(ANY_DOCTOR)}>
              <span className="font-semibold">Any available doctor</span>
              <span className="text-xs text-muted-foreground">Most open times</span>
            </Choice>
            {branchDoctors.map((item) => (
              <Choice key={item.id} selected={item.id === doctorId} onSelect={() => pickDoctor(item.id)}>
                <span className="font-semibold">{item.name}</span>
                <span className="text-xs text-muted-foreground">{item.title}</span>
              </Choice>
            ))}
          </div>
        </Step>
      )}

      {doctorReady && (
        <Step
          number={++step}
          title="Pick a date and time"
          done={!!time}
          summary={time && date ? `${dates.find((d) => d.date === date)?.label ?? date}, ${formatSlot(time)}` : undefined}
        >
          {dates.length ? (
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2" role="radiogroup" aria-label="Date">
              {dates.map((item) => (
                <button
                  key={item.date}
                  type="button"
                  role="radio"
                  aria-checked={item.date === date}
                  aria-disabled={item.full || undefined}
                  disabled={item.full}
                  title={item.full ? "Fully booked online" : undefined}
                  onClick={() => pickDate(item.date)}
                  className={cn(
                    "flex min-w-[4.5rem] shrink-0 flex-col items-center rounded-lg border bg-background px-3 py-2 text-sm transition-colors",
                    item.full && "cursor-not-allowed border-dashed opacity-50",
                    item.date === date
                      ? "border-[var(--clinic-primary)] bg-[var(--clinic-primary)] text-white"
                      : !item.full && "hover:border-[var(--clinic-primary)]",
                  )}
                >
                  <span className="text-xs font-medium opacity-80">{item.weekday}</span>
                  <span className="font-semibold">{item.label}</span>
                  {item.full && <span className="text-[10px] font-medium uppercase">Full</span>}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No open dates in the next two weeks. Please call the clinic.</p>
          )}

          {date && (
            <div className="mt-3">
              {slots.status === "loading" && (
                <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" aria-hidden /> Checking available times…
                </p>
              )}
              {slots.status === "error" && <p className="py-2 text-sm text-destructive">{slots.message}</p>}
              {slots.status === "ready" &&
                (slots.slots.length ? (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Time">
                    {slots.slots.map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        role="radio"
                        aria-checked={slot === time}
                        onClick={() => {
                          setTime(slot);
                          setStartedAt((value) => value ?? Date.now());
                          markEdited(["slot"]);
                        }}
                        className={cn(
                          "h-10 rounded-md border bg-background text-sm font-medium transition-colors",
                          slot === time
                            ? "border-[var(--clinic-primary)] bg-[var(--clinic-primary)] text-white"
                            : "hover:border-[var(--clinic-primary)]",
                        )}
                      >
                        {formatSlot(slot)}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="py-2 text-sm text-muted-foreground">
                    {slots.fullMessage ?? "Fully booked on this day. Please try another date."}
                  </p>
                ))}
              {fieldErrors.slot && (
                <p className="mt-2 flex items-center gap-2 text-sm text-destructive">
                  {fieldErrors.slot}
                  <button
                    type="button"
                    onClick={() => loadSlots(date)}
                    className="inline-flex items-center gap-1 font-medium underline"
                  >
                    <RefreshCw className="size-3.5" aria-hidden /> Refresh times
                  </button>
                </p>
              )}
            </div>
          )}
        </Step>
      )}

      {time && (
        <Step number={++step} title="Patient details" done={false}>
          <div className="space-y-4">
            <Field label="Patient's full name" htmlFor="fullName" error={fieldErrors.fullName}>
              <Input
                id="fullName"
                name="fullName"
                autoComplete="name"
                required
                maxLength={120}
                value={details.fullName}
                onChange={(event) => updateDetails({ fullName: event.target.value })}
                aria-invalid={!!fieldErrors.fullName}
                placeholder="Juan Dela Cruz"
              />
            </Field>
            <Field label="Mobile number" htmlFor="mobile" error={fieldErrors.mobile} hint={
                props.smsConfirmations
                  ? "We'll text your booking confirmation and a reminder the day before."
                  : "The clinic will use this to contact you about your visit."
              }
            >
              <Input
                id="mobile"
                name="mobile"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                required
                value={details.mobile}
                onChange={(event) => updateDetails({ mobile: event.target.value })}
                aria-invalid={!!fieldErrors.mobile}
                placeholder="0917 123 4567"
              />
            </Field>
            <Field
              label={props.smsConfirmations ? "Email (optional)" : "Email for your confirmation (optional)"}
              htmlFor="email"
              error={fieldErrors.email}
              hint={
                props.smsConfirmations
                  ? "Get the confirmation and a day-before reminder by email too. Used only for this booking."
                  : "We'll email your confirmation and a reminder the day before. Used only for this booking."
              }
            >
              <Input
                id="email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                maxLength={254}
                value={details.email}
                onChange={(event) => updateDetails({ email: event.target.value })}
                aria-invalid={!!fieldErrors.email}
                placeholder="juan@example.com"
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Birth date (optional)" htmlFor="birthDate" error={fieldErrors.birthDate}>
                <Input
                  id="birthDate"
                  name="birthDate"
                  type="date"
                  autoComplete="bday"
                  value={details.birthDate}
                  onChange={(event) => updateDetails({ birthDate: event.target.value })}
                  aria-invalid={!!fieldErrors.birthDate}
                />
              </Field>
              <Field label="Payment" htmlFor="hmo">
                <select
                  id="hmo"
                  name="hmo"
                  value={details.hmo}
                  onChange={(event) => updateDetails({ hmo: event.target.value })}
                  className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <option value="">Self-pay / cash</option>
                  {props.hmos.map((hmo) => (
                    <option key={hmo} value={hmo}>
                      HMO: {hmo}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div>
              <label className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3 text-sm">
                <input
                  type="checkbox"
                  name="consent"
                  checked={details.consent}
                  onChange={(event) => updateDetails({ consent: event.target.checked })}
                  className="mt-0.5 size-4 shrink-0 accent-[var(--clinic-primary)]"
                  aria-invalid={!!fieldErrors.consent}
                />
                <span>
                  I agree that {props.clinicName} may collect and use my name, mobile number, email (if given) and
                  birth date to schedule and prepare for this visit and to send me a booking confirmation and a reminder
                  the day before, in line with the Data Privacy Act of 2012 (RA 10173).
                </span>
              </label>
              {fieldErrors.consent && <p className="mt-1 text-sm text-destructive">{fieldErrors.consent}</p>}
            </div>

            {props.turnstileSiteKey && (
              <Turnstile key={attempt.n} siteKey={props.turnstileSiteKey} action="booking" />
            )}

            {state.status === "error" && (
              <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                {state.message}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-[var(--clinic-primary)] text-base font-semibold text-white shadow-sm transition-colors hover:bg-[var(--clinic-primary)]/90 disabled:opacity-60"
            >
              {submitting ? (
                <LoaderCircle className="size-5 animate-spin" aria-hidden />
              ) : (
                <CalendarCheck className="size-5" aria-hidden />
              )}
              {submitting ? "Booking…" : "Confirm booking"}
            </button>
          </div>
        </Step>
      )}
    </form>
  );
}

function Step({
  number,
  title,
  done,
  summary,
  children,
}: {
  number: number;
  title: string;
  done: boolean;
  summary?: string | null;
  children: ReactNode;
}) {
  return (
    <fieldset className="min-w-0 rounded-xl border bg-card p-4 shadow-sm sm:p-5">
      <legend className="sr-only">{title}</legend>
      <div className="mb-3 flex items-center gap-3" aria-hidden>
        <span
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold",
            done ? "bg-[var(--clinic-primary)] text-white" : "bg-[var(--clinic-accent)] text-[var(--clinic-primary)]",
          )}
        >
          {done ? <CircleCheck className="size-4" /> : number}
        </span>
        <span className="font-semibold">{title}</span>
        {done && summary && <span className="ml-auto truncate text-sm text-muted-foreground">{summary}</span>}
      </div>
      {children}
    </fieldset>
  );
}

function Choice({ selected, onSelect, children }: { selected: boolean; onSelect: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex flex-col items-start gap-0.5 rounded-lg border bg-background p-3 text-left transition-colors",
        selected
          ? "border-[var(--clinic-primary)] ring-2 ring-[var(--clinic-primary)]/30"
          : "hover:border-[var(--clinic-primary)]",
      )}
    >
      {children}
    </button>
  );
}

function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : (
        hint && <p className="text-xs text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

function Confirmation({
  state,
  clinicName,
  homeHref,
  manageBase,
}: {
  state: Extract<BookingState, { status: "success" }>;
  clinicName: string;
  homeHref: string;
  manageBase: string;
}) {
  const { summary } = state;
  return (
    <div className="rounded-2xl border bg-card p-6 text-center shadow-sm sm:p-8" role="status">
      <CircleCheck className="mx-auto size-14 text-[var(--clinic-primary)]" aria-hidden />
      <h2 className="mt-4 text-2xl font-bold">You&apos;re booked!</h2>
      <p className="mt-1 text-muted-foreground">See you at {clinicName}.</p>

      <div className="mx-auto mt-6 max-w-sm rounded-xl bg-[var(--clinic-accent)] p-4">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Booking reference</p>
        <p className="mt-1 font-mono text-3xl font-bold tracking-wider text-[var(--clinic-primary)]">{state.reference}</p>
      </div>

      <dl className="mx-auto mt-6 max-w-sm space-y-2 text-left text-sm">
        <Row label="Date" value={summary.date} />
        <Row label="Time" value={summary.time} />
        {summary.branch && <Row label="Branch" value={summary.branch} />}
        <Row label="Doctor" value={summary.doctor ?? "Any available doctor"} />
      </dl>

      <p className="mx-auto mt-6 max-w-sm text-sm text-muted-foreground">
        Please arrive 15 minutes early and show this reference at the front desk. Bring a valid ID, your HMO card, and
        your Senior/PWD ID if you have one.
      </p>
      <ConfirmationNotice confirmations={state.confirmations} />
      {state.manageCode && (
        <p className="mx-auto mt-4 max-w-sm text-sm">
          Need to change plans?{" "}
          <Link href={`${manageBase}/${state.manageCode}`} className="font-medium text-[var(--clinic-primary)] underline">
            Cancel or reschedule
          </Link>
          <span className="block text-xs text-muted-foreground">This link is also in your confirmation message.</span>
        </p>
      )}
      {state.demo && (
        <p className="mx-auto mt-4 max-w-sm text-xs text-amber-700">Demo mode: this booking was not saved.</p>
      )}
      <Link
        href={homeHref}
        className="mt-6 inline-flex h-10 items-center rounded-md border px-5 text-sm font-medium hover:bg-muted"
      >
        Back to clinic website
      </Link>
    </div>
  );
}

function ConfirmationNotice({
  confirmations,
}: {
  confirmations: Extract<BookingState, { status: "success" }>["confirmations"];
}) {
  const { sms, email, smsPreview, emailPreview } = confirmations;
  return (
    <div className="mx-auto mt-6 max-w-sm space-y-2 text-left text-sm">
      {sms === "queued" && (
        <p className="flex items-start gap-2">
          <MessageSquareText className="mt-0.5 size-4 shrink-0 text-[var(--clinic-primary)]" aria-hidden />
          A confirmation SMS is on its way to your mobile number.
        </p>
      )}
      {sms === "preview" &&
        smsPreview && (
          <div className="rounded-lg border border-dashed p-3">
            <p className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
              <MessageSquareText className="size-3.5" aria-hidden /> Preview: the SMS the patient would receive
            </p>
            <p className="mt-2 rounded-lg bg-muted px-3 py-2 text-[13px] leading-snug">{smsPreview}</p>
          </div>
        )}
      {email === "queued" && (
        <p className="flex items-start gap-2">
          <Mail className="mt-0.5 size-4 shrink-0 text-[var(--clinic-primary)]" aria-hidden />
          A confirmation email is on its way. Check your spam folder if you don&apos;t see it.
        </p>
      )}
      {email === "preview" && emailPreview && (
        <div className="rounded-lg border border-dashed p-3">
          <p className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <Mail className="size-3.5" aria-hidden /> Preview: the email the patient would receive
          </p>
          <p className="mt-2 rounded-lg bg-muted px-3 py-2 text-[13px] leading-snug">{emailPreview}</p>
        </div>
      )}
      {sms === "off" && email === "off" && (
        <p className="flex items-start gap-2 text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          Save or screenshot your booking reference. No confirmation message is sent without an email.
        </p>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b pb-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}
