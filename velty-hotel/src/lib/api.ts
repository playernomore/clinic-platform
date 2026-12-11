import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { currentPropertySlug } from "./tenancy";

export type PropertyType = "hotel" | "resort" | "transient";
export type HousekeepingStatus = "clean" | "dirty" | "inspecting" | "maintenance";
export type BookingStatus = "pending_deposit" | "confirmed" | "checked_in" | "checked_out" | "cancelled";
export type BookingSource =
  | "direct_web"
  | "walk_in"
  | "fb_viber"
  | "airbnb_ical"
  | "agoda_ical"
  | "bookingcom_ical"
  | "other_ical";

export type Property = {
  id: string;
  slug: string;
  name: string;
  property_type: PropertyType;
  address: string | null;
  dot_accreditation_no?: string | null;
  check_in_time: string | null;
  check_out_time: string | null;
  deposit_percent: number;
  payment_instructions: string | null;
  is_vat_registered: boolean;
  /** From the tenant's package; same values as entitlements.ical_sync / dot_reports. */
  has_ical_sync: boolean;
  has_dot_reports: boolean;
  entitlements: Entitlements;
};

/** Package limits and features (VELTY Admin core, via hotel.property_entitlements). */
export type Entitlements = {
  tier: "A" | "B" | "C";
  status: "trial" | "active" | "grace" | "suspended";
  can_write: boolean;
  max_rooms: number;
  max_desk_seats: number | null;
  ical_sync: boolean;
  dot_reports: boolean;
  lgu_reports: boolean;
  folio_dine_sync: boolean;
  drive_backup: "none" | "daily" | "realtime";
};

export type RoomType = {
  id: string;
  name: string;
  base_capacity: number;
  max_capacity: number;
  weekday_rate: number;
  weekend_rate: number;
  extra_pax_rate: number;
  photos_r2_keys: string[] | null;
};

export type Room = {
  id: string;
  property_id: string;
  room_type_id: string;
  room_number: string;
  housekeeping_status: HousekeepingStatus;
  ical_import_url?: string | null;
  ical_last_synced_at?: string | null;
  ical_last_error?: string | null;
};

export type Booking = {
  id: string;
  property_id: string;
  booking_code: string | null;
  room_id: string | null;
  room_type_id: string | null;
  guest_name: string | null;
  guest_email: string | null;
  guest_phone: string | null;
  guest_nationality: string | null;
  check_in_date: string;
  check_out_date: string;
  adults: number;
  children: number;
  sc_pwd_count: number;
  source: BookingSource;
  status: BookingStatus;
  deposit_receipt_r2_key: string | null;
  gross_room_total: number | null;
  vat_exempt_deduction: number | null;
  sc_pwd_discount: number | null;
  net_total: number | null;
  amount_paid: number;
  created_at: string;
};

export type FolioCharge = {
  id: string;
  booking_id: string;
  description: string;
  amount: number;
  charge_type: "extra_pax" | "minibar" | "restaurant" | "damage_deposit" | "dine" | "other";
  created_at: string;
};

export type PropertyPayload = {
  property: Property;
  roomTypes: RoomType[];
  supabase: { url: string; anonKey: string };
  /** Null when Turnstile isn't configured (local dev and previews). */
  turnstileSiteKey: string | null;
};

export type PublicConfig = Pick<PropertyPayload, "supabase" | "turnstileSiteKey">;

/** API path with the current property (from the page path or the staff pick). */
export function apiUrl(path: string, slug: string | null = currentPropertySlug()): string {
  if (!slug) return path;
  return `${path}${path.includes("?") ? "&" : "?"}property=${encodeURIComponent(slug)}`;
}

export async function fetchProperty(slug: string): Promise<PropertyPayload | null> {
  const res = await fetch(apiUrl("/api/property", slug));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Could not load this property.");
  return (await res.json()) as PropertyPayload;
}

export async function fetchConfig(): Promise<PublicConfig> {
  const res = await fetch("/api/config");
  if (!res.ok) throw new Error("Could not reach VELTY Hotel.");
  return (await res.json()) as PublicConfig;
}

let client: SupabaseClient | null = null;
/** Browser client on the `hotel` schema (RLS applies). */
export function getSupabase(config: PropertyPayload["supabase"]): SupabaseClient {
  client ??= createClient(config.url, config.anonKey, {
    auth: { persistSession: true },
    db: { schema: "hotel" },
  }) as unknown as SupabaseClient;
  return client;
}

/** Friendly text for errors the booking RPCs raise. */
const RPC_MESSAGES: Record<string, string> = {
  forbidden: "Your account can't do that for this property.",
  invalid_status: "This booking has moved on already. The chart will refresh.",
  room_unavailable: "That room is already taken for some of these dates.",
  too_early: "Check-in opens on the arrival date.",
  invalid_amount: "Enter a valid amount.",
  ids_required: "Enter the name, ID type and OSCA / PWD ID number of each discounted guest.",
  bir_invoice_ref_required: "Enter the Manual BIR Sales Invoice number you issued.",
  bir_invoice_ref_used: "That BIR Sales Invoice number is already on another folio.",
  balance_due: "The folio still has a balance. Collect the full amount before check-out.",
  folio_closed: "This folio is already settled.",
  invalid_method: "Choose how the guest paid.",
  subscription_suspended: "Your VELTY Hotel subscription is suspended. The owner can renew it under Billing.",
  room_limit_reached: "Your package's room limit is reached. Upgrade or add +10 Extra Rooms under Billing.",
  seat_limit_reached: "Package A includes 2 front-desk seats. Upgrade to add more staff.",
  invalid_guest_count: "Senior Citizen / PWD guests can't exceed total guests.",
  over_capacity: "Too many guests for this room.",
  invalid_name: "Enter the guest's name.",
  invalid_dates: "Check the dates.",
  addon_required: "DOT reports are not in your package. Add DOT Tourism Reports (+₱290/mo) or move to Package C under Billing.",
};
export function rpcMessage(error: { message?: string } | null | undefined): string {
  return (error?.message && RPC_MESSAGES[error.message]) || error?.message || "Something went wrong.";
}
