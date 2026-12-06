"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CalendarClock, CalendarX2, CircleCheck, LoaderCircle, ShieldCheck } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatSlot } from "@/lib/booking/slots";
import { cn } from "@/lib/utils";
import { cancelBooking, lookupBooking, rescheduleBooking, rescheduleSlots, type ManageView } from "./actions";

type Props = { slug: string; code: string; clinicName: string; clinicPhone: string | null; homeHref: string; bookHref: string };

type Mode = "view" | "reschedule" | "cancel";
type Slots = { status: "idle" | "loading" } | { status: "ready"; slots: string[]; full: string | null } | { status: "error"; message: string };

const primaryButton =
  "inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[var(--clinic-primary)] px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[var(--clinic-primary)]/90 disabled:opacity-60";
const outlineButton =
  "inline-flex h-11 items-center justify-center gap-2 rounded-md border bg-background px-5 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-60";

export function ManageForm(props: Props) {
  const [last4, setLast4] = useState("");
  const [view, setView] = useState<ManageView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("view");
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [slots, setSlots] = useState<Slots>({ status: "idle" });
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  const base = { slug: props.slug, code: props.code, last4 };

  function verify(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await lookupBooking(base);
      if (result.ok) setView(result.value);
      else {
        setError(result.message);
        setLocked(!!result.lockedOut);
      }
    });
  }

  function pickDate(value: string) {
    setDate(value);
    setTime(null);
    setSlots({ status: "loading" });
    startTransition(async () => {
      const result = await rescheduleSlots({ ...base, date: value });
      setSlots(result.ok ? { status: "ready", ...result.value } : { status: "error", message: result.message });
    });
  }

  function confirmReschedule() {
    if (!date || !time) return;
    setError(null);
    startTransition(async () => {
      const result = await rescheduleBooking({ ...base, date, time });
      if (!result.ok) {
        setError(result.message);
        if (date) pickDate(date);
        return;
      }
      setView(result.value);
      setMode("view");
      setDate(null);
      setTime(null);
      setNotice(`Done. Your visit is now on ${result.value.dateLabel} at ${result.value.timeLabel}.`);
    });
  }

  function confirmCancel() {
    setError(null);
    startTransition(async () => {
      const result = await cancelBooking({ ...base, reason });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setView(result.value);
      setMode("view");
      setNotice("Your booking has been cancelled. The clinic has been notified on their queue.");
    });
  }

  if (!view) {
    return (
      <form onSubmit={verify} className="rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <ShieldCheck className="size-10 text-[var(--clinic-primary)]" aria-hidden />
        <h2 className="mt-3 text-xl font-semibold">Confirm it&apos;s you</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter the last 4 digits of the mobile number you used to book.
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
      {notice && (
        <p className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900" role="status">
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          {notice}
        </p>
      )}

      <div className="rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">{view.cancelled ? "Cancelled booking" : "Your booking"}</h2>
          <span className="font-mono text-sm font-semibold text-[var(--clinic-primary)]">{view.reference}</span>
        </div>
        <dl className={cn("mt-4 space-y-2 text-sm", view.cancelled && "text-muted-foreground line-through")}>
          <Row label="Date" value={view.dateLabel} />
          <Row label="Time" value={view.timeLabel} />
          {view.branch && <Row label="Branch" value={view.branch} />}
          <Row label="Doctor" value={view.doctor} />
        </dl>

        {view.blocked ? (
          <p className="mt-5 rounded-lg bg-muted p-3 text-sm">{view.blocked}</p>
        ) : (
          mode === "view" && (
            <div className="mt-6 flex flex-wrap gap-2">
              {view.canReschedule ? (
                <button type="button" className={primaryButton} onClick={() => { setMode("reschedule"); setNotice(null); setError(null); }}>
                  <CalendarClock className="size-4" aria-hidden /> Reschedule
                </button>
              ) : (
                <p className="w-full text-sm text-muted-foreground">
                  This booking has already been moved twice. To change it again, please call the clinic
                  {props.clinicPhone ? ` at ${props.clinicPhone}` : ""}.
                </p>
              )}
              <button type="button" className={outlineButton} onClick={() => { setMode("cancel"); setNotice(null); setError(null); }}>
                <CalendarX2 className="size-4" aria-hidden /> Cancel booking
              </button>
            </div>
          )
        )}
        {!view.blocked && mode === "view" && (
          <p className="mt-4 text-xs text-muted-foreground">
            Changes close {view.cutoffHours === 1 ? "1 hour" : `${view.cutoffHours} hours`} before your visit.
            {view.canReschedule && ` You can reschedule ${view.reschedulesLeft === 1 ? "1 more time" : `up to ${view.reschedulesLeft} times`}.`}
          </p>
        )}
      </div>

      {mode === "reschedule" && (
        <div className="rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
          <h3 className="font-semibold">Pick a new date</h3>
          <p className="text-sm text-muted-foreground">Same doctor{view.branch ? " and branch" : ""}.</p>
          {view.dates.length ? (
            <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-2" role="radiogroup" aria-label="New date">
              {view.dates.map((item) => (
                <button
                  key={item.date}
                  type="button"
                  role="radio"
                  aria-checked={item.date === date}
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
            <p className="mt-3 text-sm text-muted-foreground">No open dates in the next two weeks. Please call the clinic.</p>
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
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="New time">
                    {slots.slots.map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        role="radio"
                        aria-checked={slot === time}
                        onClick={() => setTime(slot)}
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
                  <p className="py-2 text-sm text-muted-foreground">{slots.full ?? "No open times on this day. Please try another date."}</p>
                ))}
            </div>
          )}

          {error && <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" className={primaryButton} disabled={!time || pending} onClick={confirmReschedule}>
              {pending && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
              {time ? `Move to ${formatSlot(time)}` : "Pick a time"}
            </button>
            <button type="button" className={outlineButton} onClick={() => { setMode("view"); setError(null); }}>
              Keep my booking
            </button>
          </div>
        </div>
      )}

      {mode === "cancel" && (
        <div className="rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
          <h3 className="font-semibold">Cancel this booking?</h3>
          <p className="mt-1 text-sm text-muted-foreground">Your time will be freed for other patients.</p>
          <div className="mt-4 space-y-1.5">
            <Label htmlFor="reason">Reason (optional)</Label>
            <Textarea
              id="reason"
              maxLength={200}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Schedule conflict"
            />
            <p className="text-xs text-muted-foreground">Please don&apos;t include medical details here.</p>
          </div>
          {error && <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              className={cn(primaryButton, "bg-red-600 hover:bg-red-700")}
              disabled={pending}
              onClick={confirmCancel}
            >
              {pending && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
              Yes, cancel booking
            </button>
            <button type="button" className={outlineButton} onClick={() => { setMode("view"); setError(null); }}>
              Keep my booking
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-4 text-sm">
        {view.cancelled && (
          <Link href={props.bookHref} className="font-medium text-[var(--clinic-primary)] underline">
            Book a new visit
          </Link>
        )}
        <Link href={props.homeHref} className="text-muted-foreground underline">
          Back to {props.clinicName}
        </Link>
      </div>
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
