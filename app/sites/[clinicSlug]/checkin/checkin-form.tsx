"use client";

import { useActionState, useEffect, useState } from "react";
import { CircleCheck, LoaderCircle, Users } from "lucide-react";

import { Turnstile } from "@/components/site/turnstile";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { checkInAction, queueBoardAction, type CheckInState } from "./actions";

type Props = {
  slug: string;
  branches: string[];
  defaultBranch: string;
  selfWalkIns: boolean;
  turnstileSiteKey: string | null;
};

const primaryButton =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-[var(--clinic-primary)] px-5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-[var(--clinic-primary)]/90 disabled:opacity-60";
const outlineButton =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-md border bg-background px-5 text-base font-medium transition-colors hover:bg-muted disabled:opacity-60";

export function CheckInForm(props: Props) {
  const [state, action, pending] = useActionState<CheckInState, FormData>(checkInAction, { status: "idle" });
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [branch, setBranch] = useState(props.defaultBranch);
  const [walkIn, setWalkIn] = useState(false);
  // Controlled, so the fields survive the form reset after each answer.
  const [fullName, setFullName] = useState("");
  const [mobile, setMobile] = useState("");
  const [consent, setConsent] = useState(false);
  // A Turnstile token works once: a fresh widget after each answer.
  const [attempt, setAttempt] = useState<{ after: CheckInState; n: number }>({ after: state, n: 0 });
  if (attempt.after !== state) setAttempt({ after: state, n: attempt.n + 1 });
  const [board, setBoard] = useState<{ nowServing: string | null; waiting: number } | null>(null);


  const ticket = state.status === "ticket" ? state.ticket : null;
  useEffect(() => {
    if (!ticket) return;
    let stop = false;
    const load = async () => {
      const next = await queueBoardAction({ slug: props.slug, branch: ticket.branch ?? (branch || null) });
      if (!stop && next) setBoard(next);
    };
    void load();
    const timer = setInterval(load, 30_000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [ticket, props.slug, branch]);

  if (ticket) {
    return (
      <div className="rounded-2xl border bg-card p-6 text-center shadow-sm sm:p-8" role="status">
        <CircleCheck className="mx-auto size-10 text-emerald-600" aria-hidden />
        <p className="mt-2 font-medium">
          {ticket.kind === "already_in" ? "You're already checked in." : ticket.kind === "walk_in" ? "You're in the queue." : "You're checked in."}
        </p>
        <p className="mt-4 text-sm text-muted-foreground">Your number</p>
        <p className="font-mono text-6xl font-bold tabular-nums text-[var(--clinic-primary)]">{ticket.ticket}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {[ticket.doctor, ticket.branch].filter(Boolean).join(" · ")}
        </p>
        {ticket.inConsult ? (
          <p className="mt-4 font-medium">You&apos;re being called in now.</p>
        ) : (
          <p className="mt-4 text-sm">
            {ticket.ahead === 0 ? "You're next." : `${ticket.ahead} ${ticket.ahead === 1 ? "patient" : "patients"} ahead of you.`}
          </p>
        )}
        {board && (
          <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-muted px-4 py-2 text-sm">
            <Users className="size-4" aria-hidden />
            Now serving: <span className="font-mono font-semibold">{board.nowServing ?? "—"}</span> · {board.waiting} waiting
          </p>
        )}
        <p className="mt-6 text-xs text-muted-foreground">Keep this page open. It updates every 30 seconds. Please stay nearby.</p>
      </div>
    );
  }

  const showWalkIn = walkIn || (state.status === "not_found" && state.canWalkIn);

  return (
    <form action={action} onFocusCapture={() => setStartedAt((value) => value ?? Date.now())} className="space-y-4 rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <input type="hidden" name="slug" value={props.slug} />
      <input type="hidden" name="startedAt" value={startedAt ?? ""} />
      <input type="hidden" name="walkIn" value={walkIn ? "1" : ""} />
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>

      {props.branches.length > 1 && (
        <div className="space-y-1.5">
          <Label htmlFor="branch">Branch</Label>
          <NativeSelect id="branch" name="branch" value={branch} onChange={(e) => setBranch(e.target.value)} required>
            <option value="" disabled>
              Choose your branch
            </option>
            {props.branches.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {props.branches.length === 1 && <input type="hidden" name="branch" value={props.branches[0]} />}

      <div className="space-y-1.5">
        <Label htmlFor="fullName">Full name</Label>
        <Input
          id="fullName"
          name="fullName"
          autoComplete="name"
          required
          minLength={2}
          maxLength={120}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          className="h-12 text-base"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="mobile">Mobile number</Label>
        <Input
          id="mobile"
          name="mobile"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0917 123 4567"
          required
          value={mobile}
          onChange={(e) => setMobile(e.target.value)}
          className="h-12 text-base"
        />
      </div>

      {walkIn && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="consent"
            className="mt-1"
            required
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          <span>
            I agree that the clinic may keep my name and mobile number to register this visit, under the Data Privacy
            Act of 2012.
          </span>
        </label>
      )}

      {state.status === "error" && (
        <p className="text-sm text-destructive" role="alert">
          {state.message}
        </p>
      )}
      {state.status === "not_found" && !walkIn && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" role="alert">
          {state.message} Check the spelling and number you booked with
          {state.canWalkIn ? ", or join the queue as a walk-in." : ", or go to the front desk."}
        </p>
      )}

      {props.turnstileSiteKey && <Turnstile key={attempt.n} siteKey={props.turnstileSiteKey} action="checkin" />}

      <button type="submit" disabled={pending} className={primaryButton}>
        {pending && <LoaderCircle className="size-5 animate-spin" aria-hidden />}
        {walkIn ? "Join the queue as a walk-in" : "Check in"}
      </button>
      {props.selfWalkIns && (
        <button
          type="button"
          className={cn(outlineButton, !showWalkIn && "hidden")}
          onClick={() => setWalkIn((value) => !value)}
        >
          {walkIn ? "I have an appointment" : "I don't have an appointment"}
        </button>
      )}
      {props.selfWalkIns && !showWalkIn && (
        <button type="button" className="w-full text-center text-sm text-muted-foreground underline" onClick={() => setWalkIn(true)}>
          No appointment? Join as a walk-in
        </button>
      )}
    </form>
  );
}
