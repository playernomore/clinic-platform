import "server-only";

import type { PlatformAdmin } from "@/lib/admin/auth";
import type { LeadStatus } from "@/types/database";

import { createInventoryAdminClient } from "./client";
import { inventorySource } from "./data";

/**
 * "Ask for pricing" requests from the VELTY Inventory website
 * (velty.inventory.veltysolutions.com). They live in the Inventory Supabase
 * project's sales_leads table (velty-inventory's velty_inventory_leads.sql),
 * which anon and store users cannot read. Read here with that project's
 * service-role client, only after requirePlatformAdmin(). They show on the
 * shared Leads page even while the Inventory section is hidden.
 */

export type InventoryLead = {
  id: string;
  created_at: string;
  name: string;
  business_name: string;
  business_type: "pharmacy" | "retail" | "other";
  city: string | null;
  mobile: string;
  email: string | null;
  branches: number | null;
  interested_package: "A" | "B" | "C" | null;
  message: string | null;
  source: "website" | "manual";
  status: LeadStatus;
};

export const INVENTORY_LEAD_TYPES: Record<InventoryLead["business_type"], string> = {
  pharmacy: "Pharmacy or drugstore",
  retail: "Store or mini mart",
  other: "Other business",
};

export type InventoryLeadsResult =
  | { connected: false }
  | { connected: true; leads: InventoryLead[]; error?: string };

const KEY = "__veltyDemoInventoryLeads";
const holder = globalThis as unknown as Record<string, InventoryLead[] | undefined>;

function demoLeads(): InventoryLead[] {
  holder[KEY] ??= [
    {
      id: "00000000-0000-4000-8000-0000000054a1", created_at: "2026-12-10T05:12:00.000Z", name: "Rosa Manalo",
      business_name: "Botika Manalo", business_type: "pharmacy", city: "Calumpit, Bulacan", mobile: "09171230001",
      email: null, branches: 2, interested_package: "B", message: "Two branches, want Senior/PWD logbook.",
      source: "website", status: "new",
    },
    {
      id: "00000000-0000-4000-8000-0000000054b2", created_at: "2026-12-09T09:40:00.000Z", name: "Jun Garcia",
      business_name: "Garcia Mini Mart", business_type: "retail", city: "Guagua, Pampanga", mobile: "09181230002",
      email: "jun@example.com", branches: 1, interested_package: null, message: null, source: "website",
      status: "contacted",
    },
  ];
  return holder[KEY];
}

export async function listInventoryLeads(admin: PlatformAdmin): Promise<InventoryLeadsResult> {
  const source = inventorySource(admin);
  if (!source) return { connected: false };
  if (source === "demo") return { connected: true, leads: [...demoLeads()].sort((a, b) => b.created_at.localeCompare(a.created_at)) };
  const { data, error } = await createInventoryAdminClient()
    .from("sales_leads")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500);
  // A missing table means velty_inventory_leads.sql has not run on that project.
  if (error) return { connected: true, leads: [], error: "Could not read VELTY Inventory leads. Run velty_inventory_leads.sql on the Inventory project." };
  return { connected: true, leads: (data ?? []) as InventoryLead[] };
}

export async function updateInventoryLeadStatus(admin: PlatformAdmin, id: string, status: LeadStatus): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const source = inventorySource(admin);
  if (!source) return false;
  if (source === "demo") {
    const lead = demoLeads().find((item) => item.id === id);
    if (lead) lead.status = status;
    return Boolean(lead);
  }
  const { error } = await createInventoryAdminClient().from("sales_leads").update({ status }).eq("id", id);
  return !error;
}
