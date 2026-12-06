import "server-only";

import type { SalesLeadNoteRow, SalesLeadRow } from "@/types/database";

/**
 * Demo-mode sales leads, in memory (lost on restart, per instance on Vercel).
 * Seeded with a few fictional leads so the admin Leads page looks lived-in.
 */

type LeadStore = { leads: Map<string, SalesLeadRow>; notes: SalesLeadNoteRow[] };

const KEY = "__veltyDemoLeads";
const holder = globalThis as unknown as Record<string, LeadStore | undefined>;

function daysAgo(days: number, now = Date.now()): string {
  return new Date(now - days * 86_400_000).toISOString();
}

function dateOnly(daysFromNow: number): string {
  return new Date(Date.now() + daysFromNow * 86_400_000).toISOString().slice(0, 10);
}

function seed(): LeadStore {
  const base = {
    email: null,
    message: null,
    interested_tier: null,
    lost_reason: null,
    next_follow_up_on: null,
    converted_clinic_id: null,
  } as const;
  const rows: SalesLeadRow[] = [
    {
      ...base,
      id: "1ead0000-0000-4000-8000-000000000001",
      created_at: daysAgo(0.2),
      updated_at: daysAgo(0.2),
      name: "Dra. Liza Manalo",
      clinic_name: "Manalo OB-GYN Clinic",
      specialty: "OB-GYN",
      city: "Angeles City",
      mobile: "09171110001",
      doctors: 1,
      branches: 1,
      message: "We still use a paper logbook. Patients line up at 6 AM.",
      source: "website",
      status: "new",
    },
    {
      ...base,
      id: "1ead0000-0000-4000-8000-000000000002",
      created_at: daysAgo(2),
      updated_at: daysAgo(1),
      name: "Mark Villanueva",
      clinic_name: "Smile Line Dental",
      specialty: "Dental",
      city: "San Fernando, La Union",
      mobile: "09181110002",
      email: "mark@smileline.demo",
      doctors: 3,
      branches: 2,
      source: "website",
      status: "demo_scheduled",
      interested_tier: "B",
      next_follow_up_on: dateOnly(1),
    },
    {
      ...base,
      id: "1ead0000-0000-4000-8000-000000000003",
      created_at: daysAgo(6),
      updated_at: daysAgo(3),
      name: "Dr. Ramon Garcia",
      clinic_name: "Garcia Children's Clinic",
      specialty: "Pediatrics",
      city: "Malolos, Bulacan",
      mobile: "09191110003",
      doctors: 2,
      branches: 1,
      source: "manual",
      status: "demo_done",
      interested_tier: "B",
      next_follow_up_on: dateOnly(-1),
    },
    {
      ...base,
      id: "1ead0000-0000-4000-8000-000000000004",
      created_at: daysAgo(14),
      updated_at: daysAgo(10),
      name: "Ana Torres",
      clinic_name: "Torres Family Polyclinic",
      specialty: "Polyclinic",
      city: "Dagupan City",
      mobile: "09201110004",
      doctors: 8,
      branches: 3,
      source: "website",
      status: "lost",
      lost_reason: "Went with their current HMO's free system for now",
    },
  ];
  const notes: SalesLeadNoteRow[] = [
    {
      id: "1ead0000-0000-4000-8000-0000000000a1",
      lead_id: rows[1].id,
      author_id: null,
      kind: "status",
      body: "Status: New → Demo scheduled",
      created_at: daysAgo(1),
    },
    {
      id: "1ead0000-0000-4000-8000-0000000000a2",
      lead_id: rows[1].id,
      author_id: null,
      kind: "note",
      body: "Called Mark. Demo at the Agoo branch on Thursday 2 PM. Wants SMS reminders.",
      created_at: daysAgo(1),
    },
    {
      id: "1ead0000-0000-4000-8000-0000000000a3",
      lead_id: rows[2].id,
      author_id: null,
      kind: "note",
      body: "Referral from Dr. Santos. Demo done, liked the TV queue. Sent the /pricing link.",
      created_at: daysAgo(3),
    },
  ];
  return { leads: new Map(rows.map((row) => [row.id, row])), notes };
}

export function demoLeads(): LeadStore {
  return (holder[KEY] ??= seed());
}
