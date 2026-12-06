import "server-only";

import type { SiteContext } from "@/lib/site";
import { doctorsForBranch, scheduleForBranch, type ClinicBranch, type ClinicDoctor } from "@/lib/theme";
import { availableSlots, bookableDates, dayFullReason, type BookableDate, type DayLimits } from "./slots";
import { getBookedSlots, getOnlineCounts } from "./store";

type SiteData = Pick<SiteContext, "clinic" | "theme">;

/** Resolves branch/doctor ids from the request against the clinic's published theme. */
export function resolveSelection(
  site: SiteData,
  branchId: string | null | undefined,
  doctorId: string | null | undefined,
): { branch: ClinicBranch | null; doctor: ClinicDoctor | null; valid: boolean } {
  const { branches } = site.theme;
  const branch =
    branches.length === 1 ? branches[0] : (branches.find((item) => item.id === branchId) ?? null);
  const doctors = doctorsForBranch(site.theme, branch?.id ?? null);
  const doctor = doctors.length === 1 ? doctors[0] : (doctors.find((item) => item.id === doctorId) ?? null);

  const valid =
    (branches.length <= 1 || branch !== null) && (!doctorId || doctorId === "any" || doctor !== null);
  return { branch, doctor, valid };
}

export function dayLimits(site: SiteData): DayLimits {
  const { theme } = site;
  return {
    maxDailyPerBranch: theme.maxDailyPerBranch,
    doctorMax: (name) => theme.doctors.find((d) => d.name === name)?.maxDaily ?? theme.maxDailyPerDoctor,
  };
}

/** Bookable dates for a branch; days at the branch (or clinic) daily cap are marked full. */
export async function datesForBranch(site: SiteData, branch: ClinicBranch | null, now: Date): Promise<BookableDate[]> {
  const dates = bookableDates(scheduleForBranch(site.theme, branch?.id ?? null), site.theme.slotMinutes, now);
  if (!dates.length || site.theme.maxDailyPerBranch === null) return dates;
  const counts = await getOnlineCounts(site.clinic.id, dates[0].date, dates[dates.length - 1].date).catch(() => null);
  if (!counts) return dates;
  const limits = dayLimits(site);
  return dates.map((d) => ({ ...d, full: dayFullReason(counts.get(d.date) ?? [], limits, branch?.name ?? null, null) === "branch" }));
}

export type SlotsForResult = { slots: string[]; full: "branch" | "doctor" | null };

export async function slotsFor(
  site: SiteData,
  branch: ClinicBranch | null,
  doctor: ClinicDoctor | null,
  date: string,
  now: Date,
): Promise<SlotsForResult> {
  const limits = dayLimits(site);
  const capped = limits.maxDailyPerBranch !== null || (doctor !== null && limits.doctorMax(doctor.name) !== null);
  const [booked, counts] = await Promise.all([
    getBookedSlots(site.clinic.id, date, branch?.name ?? null),
    capped ? getOnlineCounts(site.clinic.id, date, date) : Promise.resolve(new Map()),
  ]);
  const full = capped ? dayFullReason(counts.get(date) ?? [], limits, branch?.name ?? null, doctor?.name ?? null) : null;
  if (full) return { slots: [], full };
  return {
    full: null,
    slots: availableSlots({
      schedule: scheduleForBranch(site.theme, branch?.id ?? null),
      slotMinutes: site.theme.slotMinutes,
      date,
      now,
      booked,
      doctor: doctor?.name ?? null,
      capacity: doctorsForBranch(site.theme, branch?.id ?? null).length,
      perSlot: site.theme.slotCapacity,
    }),
  };
}
