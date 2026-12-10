import "server-only";

import { demoClinicList } from "@/lib/demo/clinic-registry";
import type { SupportMessageRow, SupportTicketRow } from "@/types/database";

/**
 * Demo-mode support tickets, in memory (lost on restart, per Worker instance).
 * Seeded with one answered ticket so the demo inbox and the clinic's Support
 * page are not empty.
 */

type SupportStore = { tickets: Map<string, SupportTicketRow>; messages: SupportMessageRow[]; nextNumber: number };

const KEY = "__veltyDemoSupport";
const holder = globalThis as unknown as Record<string, SupportStore | undefined>;

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

function seed(): SupportStore {
  const id = "5a990000-0000-4000-8000-000000000001";
  const clinic = demoClinicList()[0];
  const ticket: SupportTicketRow = {
    id,
    number: 1001,
    product: "care",
    tenant_id: clinic?.id ?? "demo",
    tenant_name: clinic?.name ?? "Demo clinic",
    requester_user_id: null,
    requester_name: "Clinic owner",
    requester_email: "owner@example.com",
    requester_role: "owner",
    subject: "How do I add a second doctor?",
    category: "question",
    status: "waiting",
    created_at: hoursAgo(26),
    updated_at: hoursAgo(25),
    last_message_at: hoursAgo(25),
    closed_at: null,
  };
  return {
    tickets: new Map([[id, ticket]]),
    messages: [
      {
        id: crypto.randomUUID(),
        ticket_id: id,
        author: "customer",
        author_name: "Clinic owner",
        author_email: "owner@example.com",
        body: "Our associate doctor starts next week. Where do I add her so patients can book her?",
        created_at: hoursAgo(26),
      },
      {
        id: crypto.randomUUID(),
        ticket_id: id,
        author: "staff",
        author_name: "VELTY Support",
        author_email: null,
        body: "Hi! Go to Settings > Staff, press Invite, and choose the Doctor role. She gets an email to set her password, then she shows on your booking page.",
        created_at: hoursAgo(25),
      },
    ],
    nextNumber: 1002,
  };
}

export function demoSupport(): SupportStore {
  holder[KEY] ??= seed();
  return holder[KEY];
}
