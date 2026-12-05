import "server-only";

import type { SiteContext } from "@/lib/site";
import { doctorsForBranch, scheduleForBranch, type ClinicBranch, type ClinicDoctor } from "@/lib/theme";
import { availableSlots, bookableDates, type BookableDate } from "./slots";
import { getBookedSlots } from "./store";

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

export function datesForBranch(site: SiteData, branchId: string | null, now: Date): BookableDate[] {
  return bookableDates(scheduleForBranch(site.theme, branchId), site.theme.slotMinutes, now);
}

export async function slotsFor(
  site: SiteData,
  branch: ClinicBranch | null,
  doctor: ClinicDoctor | null,
  date: string,
  now: Date,
): Promise<string[]> {
  const booked = await getBookedSlots(site.clinic.id, date, branch?.name ?? null);
  return availableSlots({
    schedule: scheduleForBranch(site.theme, branch?.id ?? null),
    slotMinutes: site.theme.slotMinutes,
    date,
    now,
    booked,
    doctor: doctor?.name ?? null,
    capacity: doctorsForBranch(site.theme, branch?.id ?? null).length,
  });
}
