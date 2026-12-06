import "server-only";

import { manilaNow } from "@/lib/booking/slots";
import { demoAppointmentsToday } from "@/lib/demo/staff-store";
import type { ClinicTheme } from "@/lib/theme";
import { eachDay } from "./range";
import type { Breakdown, ClinicReport } from "./types";

/**
 * Demo reports (no Supabase): today's visits come from the in-memory demo
 * queue; earlier days are generated deterministically per clinic and date,
 * so numbers stay stable between page loads. Aggregated the same way as
 * clinic_report() in 008.
 */

type Visit = {
  date: string;
  hour: number;
  status: "completed" | "no_show" | "cancelled" | "open";
  online: boolean;
  doctor: string | null;
  branch: string | null;
  hmo: string | null;
  fee: number | null;
  seniorPwd: boolean;
  patient: string;
  firstTime: boolean;
  waitMin: number | null;
  consultMin: number | null;
};

function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function generatedDay(clinicId: string, theme: ClinicTheme, date: string, scale: number): Visit[] {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (weekday === 0) return []; // closed Sundays
  const rand = rng(`${clinicId}:${date}`);
  const count = Math.round((weekday === 6 ? 0.6 : 1) * scale * (0.7 + rand() * 0.6));
  const doctors = theme.doctors.length ? theme.doctors : [{ name: null, branches: [] as string[] }];
  const branchName = new Map(theme.branches.map((b) => [b.id, b.name]));
  const visits: Visit[] = [];
  for (let i = 0; i < count; i++) {
    const doctor = doctors[Math.floor(rand() * doctors.length)];
    const branchIds = doctor.branches.length ? doctor.branches : theme.branches.map((b) => b.id);
    const branchId = branchIds.length ? branchIds[Math.floor(rand() * branchIds.length)] : null;
    const roll = rand();
    const status: Visit["status"] = roll < 0.07 ? "no_show" : roll < 0.11 ? "cancelled" : "completed";
    const hmo = theme.hmos.length && rand() < 0.35 ? theme.hmos[Math.floor(rand() * theme.hmos.length)] : null;
    const peak = rand() < 0.6 ? 9 + Math.floor(rand() * 3) : 13 + Math.floor(rand() * 4);
    visits.push({
      date,
      hour: Math.min(peak, 17),
      status,
      online: rand() < 0.55,
      doctor: doctor.name,
      branch: branchId ? (branchName.get(branchId) ?? null) : null,
      hmo,
      fee: status === "completed" ? [500, 700, 800, 1000][Math.floor(rand() * 4)] : null,
      seniorPwd: rand() < 0.12,
      patient: `${date}:${i}`,
      firstTime: rand() < 0.3,
      waitMin: status === "completed" ? Math.round(5 + rand() * 35) : null,
      consultMin: status === "completed" ? Math.round(10 + rand() * 15) : null,
    });
  }
  return visits;
}

function todayVisits(clinicId: string, now: Date): Visit[] {
  const { appointments, patients } = demoAppointmentsToday(clinicId, now);
  const minutes = (a: string | null, b: string | null) =>
    a && b ? Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60000)) : null;
  return appointments.map((a) => ({
    date: manilaNow(new Date(a.scheduled_at)).date,
    hour: Math.floor(manilaNow(new Date(a.scheduled_at)).minutes / 60),
    status:
      a.status === "completed" || a.status === "no_show" || a.status === "cancelled" ? a.status : ("open" as const),
    online: a.visit_type === "online_booking",
    doctor: a.requested_doctor,
    branch: a.branch_name,
    hmo: a.hmo_provider,
    fee: a.status === "completed" ? (a.fee_php ?? null) : null,
    seniorPwd: !!patients.get(a.patient_id)?.senior_pwd_id,
    patient: a.patient_id,
    firstTime: false,
    waitMin: minutes(a.checked_in_at, a.consult_started_at),
    consultMin: minutes(a.consult_started_at, a.completed_at),
  }));
}

function group(visits: Visit[], key: (v: Visit) => string, withFees = false): Breakdown[] {
  const map = new Map<string, Breakdown>();
  for (const v of visits) {
    const name = key(v);
    const row = map.get(name) ?? { name, visits: 0, completed: 0, no_show: 0, ...(withFees ? { fee_total: 0 } : {}) };
    row.visits++;
    if (v.status === "completed") row.completed! += 1;
    if (v.status === "no_show") row.no_show! += 1;
    if (withFees && v.status === "completed") row.fee_total! += v.fee ?? 0;
    map.set(name, row);
  }
  return [...map.values()].sort((a, b) => b.visits - a.visits);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function aggregate(visits: Visit[]): ClinicReport {
  const seen = visits.filter((v) => v.status !== "cancelled" && v.status !== "no_show");
  const waits = seen.filter((v) => v.waitMin !== null).map((v) => v.waitMin!);
  const consults = seen.filter((v) => v.consultMin !== null).map((v) => v.consultMin!);
  const avg = (xs: number[]) => (xs.length ? round1(xs.reduce((s, x) => s + x, 0) / xs.length) : null);
  const patients = new Set(visits.map((v) => v.patient));
  const newPatients = new Set(visits.filter((v) => v.firstTime).map((v) => v.patient));
  const completed = visits.filter((v) => v.status === "completed");
  const byDay = new Map<string, { date: string; visits: number; completed: number; no_show: number }>();
  for (const v of visits) {
    const row = byDay.get(v.date) ?? { date: v.date, visits: 0, completed: 0, no_show: 0 };
    row.visits++;
    if (v.status === "completed") row.completed++;
    if (v.status === "no_show") row.no_show++;
    byDay.set(v.date, row);
  }
  const byHour = new Map<number, number>();
  for (const v of seen) byHour.set(v.hour, (byHour.get(v.hour) ?? 0) + 1);
  return {
    totals: {
      visits: visits.length,
      completed: completed.length,
      no_show: visits.filter((v) => v.status === "no_show").length,
      cancelled: visits.filter((v) => v.status === "cancelled").length,
      open: visits.filter((v) => v.status === "open").length,
      online: visits.filter((v) => v.online).length,
      walk_in: visits.filter((v) => !v.online).length,
      unique_patients: patients.size,
      new_patients: newPatients.size,
      senior_pwd: seen.filter((v) => v.seniorPwd).length,
      fee_total: completed.reduce((s, v) => s + (v.fee ?? 0), 0),
      fee_visits: completed.filter((v) => v.fee !== null).length,
    },
    wait: { avg_wait_min: avg(waits), max_wait_min: waits.length ? Math.max(...waits) : null, avg_consult_min: avg(consults) },
    by_day: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
    by_hour: [...byHour.entries()].sort((a, b) => a[0] - b[0]).map(([hour, visits]) => ({ hour, visits })),
    by_doctor: group(visits, (v) => v.doctor ?? "Next available"),
    by_branch: group(visits, (v) => v.branch ?? "Main", true),
    by_payment: group(seen, (v) => v.hmo ?? "Self-pay").map(({ name, visits }) => ({ name, visits })),
    messages: [],
  };
}

export function demoReport(
  clinicId: string,
  theme: ClinicTheme,
  range: { from: string; to: string; branch: string | null },
  now: Date,
  /** false: generate today too (sample report for the locked preview, no demo queue). */
  liveToday = true,
): ClinicReport {
  const today = manilaNow(now).date;
  const scale = Math.max(6, Math.min(40, theme.doctors.length * 7));
  let visits: Visit[] = [];
  for (const date of eachDay(range.from, range.to)) {
    if (date > today) break;
    visits = visits.concat(date === today && liveToday ? todayVisits(clinicId, now) : generatedDay(clinicId, theme, date, scale));
  }
  if (range.branch) visits = visits.filter((v) => v.branch === range.branch);
  const report = aggregate(visits);
  // Demo: plausible confirmation/reminder counts for online bookings.
  const online = visits.filter((v) => v.online).length;
  report.messages = online
    ? [
        { kind: "confirmation", channel: "email", status: "sent", count: Math.round(online * 0.6) },
        { kind: "reminder", channel: "email", status: "sent", count: Math.round(online * 0.5) },
        { kind: "confirmation", channel: "email", status: "failed", count: Math.round(online * 0.02) },
      ]
    : [];
  return report;
}
