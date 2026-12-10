import { createClient, type SupabaseClient } from "@supabase/supabase-js";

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
  has_ical_sync: boolean;
  has_dot_reports: boolean;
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
  osca_pwd_ids: string[] | null;
  source: BookingSource;
  status: BookingStatus;
  deposit_receipt_r2_key: string | null;
  guest_id_r2_key: string | null;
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
  charge_type: "extra_pax" | "minibar" | "restaurant" | "damage_deposit";
  created_at: string;
};

export type PropertyPayload = {
  property: Property;
  roomTypes: RoomType[];
  supabase: { url: string; anonKey: string };
  /** Null when Turnstile isn't configured (local dev and previews). */
  turnstileSiteKey: string | null;
};

/** Keeps `?property=` (local dev / previews) on API calls. */
export function apiUrl(path: string): string {
  const property = new URLSearchParams(window.location.search).get("property");
  if (!property) return path;
  return `${path}${path.includes("?") ? "&" : "?"}property=${encodeURIComponent(property)}`;
}

export async function fetchProperty(): Promise<PropertyPayload | null> {
  const res = await fetch(apiUrl("/api/property"));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Could not load this property.");
  return (await res.json()) as PropertyPayload;
}

let client: SupabaseClient | null = null;
export function getSupabase(config: PropertyPayload["supabase"]): SupabaseClient {
  client ??= createClient(config.url, config.anonKey, { auth: { persistSession: true } });
  return client;
}

/** Friendly text for errors the booking RPCs raise. */
const RPC_MESSAGES: Record<string, string> = {
  forbidden: "Your account can't do that for this property.",
  invalid_status: "This booking has moved on already. The chart will refresh.",
  room_unavailable: "That room is already taken for some of these dates.",
  too_early: "Check-in opens on the arrival date.",
  invalid_amount: "Enter a valid amount.",
  ids_required: "Enter one OSCA / PWD ID number per discounted guest.",
  invalid_guest_count: "Senior Citizen / PWD guests can't exceed total guests.",
  over_capacity: "Too many guests for this room.",
  invalid_name: "Enter the guest's name.",
  invalid_dates: "Check the dates.",
  addon_required: "DOT reports are not switched on for this property.",
};
export function rpcMessage(error: { message?: string } | null | undefined): string {
  return (error?.message && RPC_MESSAGES[error.message]) || error?.message || "Something went wrong.";
}
