"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ExternalLink } from "lucide-react";

import { saveClinicDetailsAction, saveScheduleAction, type SetupResult } from "@/app/app/setup/actions";
import { addWalkInAction, type WalkInState } from "@/app/app/queue/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { queueErrorMessage } from "@/lib/queue/rules";
import { SLOT_OPTIONS } from "@/lib/settings/site";
import { WEEKDAYS, type SetupStep, type SetupStepId } from "@/lib/setup/steps";
import { cn } from "@/lib/utils";

type Props = {
  steps: SetupStep[];
  startAt: SetupStepId;
  welcome: boolean;
  clinicName: string;
  siteUrl: string;
  details: { specialty: string; phone: string; email: string; address: string; city: string };
  schedule: {
    doctorName: string;
    doctorTitle: string;
    slotMinutes: number;
    /** Same hours every open day, or null when the clinic has split hours. */
    simple: { days: number[]; open: string; close: string } | null;
    /** Starting point if the owner chooses to replace split hours. */
    fallback: { days: number[]; open: string; close: string };
    summary: { days: string; time: string }[];
  };
  walkIn: { branch: string | null };
};

export function SetupWizard(props: Props) {
  const router = useRouter();
  const [current, setCurrent] = useState<SetupStepId>(props.startAt);
  const [finished, setFinished] = useState(false);
  const index = props.steps.findIndex((step) => step.id === current);

  function goNext() {
    router.refresh();
    const next = props.steps[index + 1];
    if (next) setCurrent(next.id);
    else setFinished(true);
  }

  if (finished) return <AllSet siteUrl={props.siteUrl} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          {props.welcome ? `Welcome to VELTY Care` : `Set up ${props.clinicName}`}
        </h1>
        <p className="mt-1 text-muted-foreground">
          Three quick steps, about 5 minutes. You can skip any step and come back from your dashboard.
        </p>
      </div>

      <ol className="grid gap-2 sm:grid-cols-3" aria-label="Setup steps">
        {props.steps.map((step, i) => (
          <li key={step.id}>
            <button
              type="button"
              onClick={() => setCurrent(step.id)}
              aria-current={step.id === current ? "step" : undefined}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                step.id === current ? "border-foreground bg-muted/50" : "hover:bg-muted/40",
              )}
            >
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                  step.done && "border-foreground bg-foreground text-background",
                )}
              >
                {step.done ? <Check className="size-3.5" aria-label="Done" /> : i + 1}
              </span>
              <span className="font-medium">{step.title}</span>
            </button>
          </li>
        ))}
      </ol>

      {current === "details" && <DetailsStep initial={props.details} onDone={goNext} />}
      {current === "schedule" && <ScheduleStep initial={props.schedule} onDone={goNext} />}
      {current === "appointment" && (
        <AppointmentStep branch={props.walkIn.branch} siteUrl={props.siteUrl} onDone={goNext} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm">
        <div className="flex gap-2">
          {index > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setCurrent(props.steps[index - 1].id)}>
              Back
            </Button>
          )}
          {index < props.steps.length - 1 && (
            <Button variant="ghost" size="sm" onClick={() => setCurrent(props.steps[index + 1].id)}>
              Skip this step
            </Button>
          )}
        </div>
        <Link href="/app" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
          Finish later
        </Link>
      </div>
    </div>
  );
}

function StepCard({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function useSave(onDone: () => void) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function save(run: () => Promise<SetupResult>) {
    setError(null);
    startTransition(async () => {
      const result = await run();
      if (result.ok) onDone();
      else setError(result.message);
    });
  }
  return { pending, error, save };
}

function ErrorLine({ error }: { error: string | null }) {
  return (
    <p aria-live="polite" className="text-sm text-destructive">
      {error}
    </p>
  );
}

function DetailsStep({ initial, onDone }: { initial: Props["details"]; onDone: () => void }) {
  const [form, setForm] = useState(initial);
  const { pending, error, save } = useSave(onDone);
  const field = (key: keyof Props["details"]) => ({
    value: form[key],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: event.target.value }),
  });

  return (
    <StepCard title="Your clinic details" description="These show on your clinic website, booking page and patient messages.">
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          save(() => saveClinicDetailsAction(form));
        }}
      >
        <div className="grid gap-2">
          <Label htmlFor="setup-phone">Phone or mobile</Label>
          <Input id="setup-phone" required inputMode="tel" placeholder="0917 123 4567" maxLength={40} {...field("phone")} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="setup-email">Clinic email (optional)</Label>
          <Input id="setup-email" type="email" placeholder="hello@yourclinic.com" maxLength={254} {...field("email")} />
        </div>
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor="setup-address">Address</Label>
          <Input id="setup-address" required placeholder="Unit, building, street, barangay" maxLength={200} {...field("address")} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="setup-city">City</Label>
          <Input id="setup-city" placeholder="Quezon City" maxLength={80} {...field("city")} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="setup-specialty">Specialty (optional)</Label>
          <Input id="setup-specialty" placeholder="Pediatrics" maxLength={80} {...field("specialty")} />
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save and continue"}
          </Button>
          <ErrorLine error={error} />
        </div>
      </form>
    </StepCard>
  );
}

function ScheduleStep({ initial, onDone }: { initial: Props["schedule"]; onDone: () => void }) {
  const [doctorName, setDoctorName] = useState(initial.doctorName);
  const [doctorTitle, setDoctorTitle] = useState(initial.doctorTitle);
  const [slotMinutes, setSlotMinutes] = useState(initial.slotMinutes);
  const [editHours, setEditHours] = useState(initial.simple !== null);
  const [hours, setHours] = useState(initial.simple ?? initial.fallback);
  const { pending, error, save } = useSave(onDone);

  function toggleDay(day: number) {
    setHours((current) => ({
      ...current,
      days: current.days.includes(day) ? current.days.filter((d) => d !== day) : [...current.days, day],
    }));
  }

  return (
    <StepCard
      title="Your doctor and clinic hours"
      description="Patients pick a doctor and a time from these when they book online. Add more doctors later in Settings > Website."
    >
      <form
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          save(() => saveScheduleAction({ doctorName, doctorTitle, slotMinutes, hours: editHours ? hours : null }));
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="setup-doctor">Doctor&apos;s name</Label>
            <Input
              id="setup-doctor"
              required
              minLength={2}
              maxLength={80}
              placeholder="Dr. Maria Santos"
              value={doctorName}
              onChange={(event) => setDoctorName(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="setup-title">Title or specialty (optional)</Label>
            <Input
              id="setup-title"
              maxLength={80}
              placeholder="Pediatrician"
              value={doctorTitle}
              onChange={(event) => setDoctorTitle(event.target.value)}
            />
          </div>
        </div>

        <fieldset className="grid gap-3">
          <legend className="mb-2 text-sm font-medium">Clinic hours</legend>
          {editHours ? (
            <>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Open days">
                {WEEKDAYS.map(({ day, label }) => {
                  const on = hours.days.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleDay(day)}
                      className={cn(
                        "h-9 min-w-12 rounded-md border px-3 text-sm font-medium transition-colors",
                        on ? "border-foreground bg-foreground text-background" : "hover:bg-muted",
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <div className="grid max-w-md grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="setup-open">Opens</Label>
                  <Input
                    id="setup-open"
                    type="time"
                    required
                    value={hours.open}
                    onChange={(event) => setHours({ ...hours, open: event.target.value })}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="setup-close">Closes</Label>
                  <Input
                    id="setup-close"
                    type="time"
                    required
                    value={hours.close}
                    onChange={(event) => setHours({ ...hours, close: event.target.value })}
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Need a lunch break or different hours per day? Set them later in Settings &gt; Website.
              </p>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm">
              <ul className="space-y-0.5">
                {initial.summary.map((row) => (
                  <li key={row.days}>
                    <span className="font-medium">{row.days}</span> {row.time}
                  </li>
                ))}
              </ul>
              <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={() => setEditHours(true)}>
                Change hours
              </Button>
            </div>
          )}
        </fieldset>

        <div className="grid max-w-xs gap-2">
          <Label htmlFor="setup-slot">Length of each appointment</Label>
          <NativeSelect id="setup-slot" value={slotMinutes} onChange={(event) => setSlotMinutes(Number(event.target.value))}>
            {SLOT_OPTIONS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes} minutes
              </option>
            ))}
          </NativeSelect>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save and continue"}
          </Button>
          <ErrorLine error={error} />
        </div>
      </form>
    </StepCard>
  );
}

const initialWalkIn: WalkInState = { status: "idle" };

function AppointmentStep({ branch, siteUrl, onDone }: { branch: string | null; siteUrl: string; onDone: () => void }) {
  const [state, formAction, pending] = useActionState(addWalkInAction, initialWalkIn);
  const router = useRouter();

  useEffect(() => {
    if (state.status === "added") router.refresh();
  }, [state, router]);

  if (state.status === "added") {
    return (
      <StepCard title="Your first patient is in the queue" description={`${state.name} is now in today's queue.`}>
        <div className="flex flex-wrap gap-3">
          <Button onClick={onDone}>Finish setup</Button>
          <Button variant="outline" asChild>
            <Link href="/app/queue">Open the queue</Link>
          </Button>
        </div>
      </StepCard>
    );
  }

  return (
    <StepCard
      title="Add your first patient"
      description="Try it with a real patient or with yourself. They go into today's front desk queue."
    >
      <form action={formAction} className="grid gap-4 sm:grid-cols-2">
        {branch && <input type="hidden" name="branch" value={branch} />}
        <div className="grid gap-2">
          <Label htmlFor="setup-patient">Patient&apos;s full name</Label>
          <Input id="setup-patient" name="fullName" required minLength={2} maxLength={120} autoComplete="off" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="setup-mobile">Mobile (optional)</Label>
          <Input id="setup-mobile" name="mobile" inputMode="tel" placeholder="0917 123 4567" autoComplete="off" />
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add to today's queue"}
          </Button>
          <p aria-live="polite" className="text-sm text-destructive">
            {state.status === "error" && queueErrorMessage(state.reason)}
          </p>
        </div>
      </form>
      <p className="mt-6 border-t pt-4 text-sm text-muted-foreground">
        Prefer to see what patients see?{" "}
        <a href={`${siteUrl}/book`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4">
          Book a test appointment on your website <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </p>
    </StepCard>
  );
}

function AllSet({ siteUrl }: { siteUrl: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-2xl">Your clinic is ready</CardTitle>
        <CardDescription>
          Patients can now book online, and your front desk can run the queue. Here is what most clinics do next.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/app/queue">Open the front desk queue</Link>
        </Button>
        <Button variant="outline" asChild>
          <Link href="/app/settings/staff">Invite your staff</Link>
        </Button>
        <Button variant="outline" asChild>
          <a href={siteUrl} target="_blank" rel="noopener">
            View your website
          </a>
        </Button>
        <Button variant="ghost" asChild>
          <Link href="/app">Go to dashboard</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
