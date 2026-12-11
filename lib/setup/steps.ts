import type { ClinicTheme, ScheduleWindow } from "@/lib/theme";

/**
 * First-run setup for a new clinic: three steps that take a trial owner from an
 * empty clinic to their first patient in the queue. Progress is worked out from
 * the clinic's own data, so the wizard picks up where the owner left off on any
 * device, and finishing a step elsewhere (e.g. Settings > Website) counts too.
 */

export type SetupStepId = "details" | "schedule" | "appointment";

export type SetupStep = {
  id: SetupStepId;
  title: string;
  description: string;
  done: boolean;
};

export type SetupProgress = {
  steps: SetupStep[];
  doneCount: number;
  complete: boolean;
  /** The first step that is not done yet (or the last step once all are done). */
  next: SetupStepId;
};

export const SETUP_STEP_IDS: SetupStepId[] = ["details", "schedule", "appointment"];

export function isSetupStepId(value: unknown): value is SetupStepId {
  return typeof value === "string" && (SETUP_STEP_IDS as string[]).includes(value);
}

export function setupProgress(theme: Pick<ClinicTheme, "phone" | "address" | "doctors">, appointmentCount: number): SetupProgress {
  const steps: SetupStep[] = [
    {
      id: "details",
      title: "Add your clinic details",
      description: "Phone number and address, so patients can find and reach you.",
      done: !!theme.phone && !!theme.address,
    },
    {
      id: "schedule",
      title: "Set your doctor and clinic hours",
      description: "Who sees patients and when. Online booking uses these hours.",
      done: theme.doctors.length > 0,
    },
    {
      id: "appointment",
      title: "Add your first patient",
      description: "Put a patient in today's queue, or book one from your website.",
      done: appointmentCount > 0,
    },
  ];
  const doneCount = steps.filter((step) => step.done).length;
  return {
    steps,
    doneCount,
    complete: doneCount === steps.length,
    next: steps.find((step) => !step.done)?.id ?? "appointment",
  };
}

/** Cookie that hides the dashboard checklist. Holds the ids of the clinics it is hidden for. */
export const SETUP_HIDDEN_COOKIE = "velty_setup_hidden";

export function hiddenClinicIds(value: string | undefined): string[] {
  return (value ?? "").split(".").filter((id) => /^[0-9a-f-]{36}$/i.test(id));
}

export const WEEKDAYS = [
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
  { day: 0, label: "Sun" },
];

/**
 * The simple form of a schedule the wizard can edit: the same hours on every
 * open day. Returns null when the clinic has split or different hours per day,
 * which only the full website editor can show.
 */
export function simpleHours(schedule: ScheduleWindow[]): { days: number[]; open: string; close: string } | null {
  if (!schedule.length) return { days: [1, 2, 3, 4, 5], open: "09:00", close: "17:00" };
  const { open, close } = schedule[0];
  const days = schedule.map((window) => window.day);
  const uniform = schedule.every((window) => window.open === open && window.close === close);
  if (!uniform || new Set(days).size !== days.length) return null;
  return { days: [...days].sort((a, b) => a - b), open, close };
}
