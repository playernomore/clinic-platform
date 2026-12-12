/**
 * VELTY Hotel packages (restructure spec, 2026-12-11). 0% commission on
 * direct bookings; annual billing is 15% off, rounded down to the nearest ₱5.
 * Display and pre-fill only: the limits that are ENFORCED come from VELTY
 * Admin (core.plan_limits) through hotel.entitlements().
 */

export type Tier = "A" | "B" | "C";
export type Cycle = "monthly" | "annual";

export type Package = {
  tier: Tier;
  name: string;
  monthly: number;
  /** Per month, billed yearly. */
  annualMonthly: number;
  rooms: number;
  properties: number;
  storageGb: number;
  seats: string;
  features: string[];
};

export const PACKAGES: readonly Package[] = [
  {
    tier: "A", name: "Package A", monthly: 1490, annualMonthly: 1265, rooms: 8, properties: 1, storageGb: 15,
    seats: "2 front-desk seats",
    features: ["0%-commission direct booking", "Visual room tape chart", "Mobile housekeeping board", "Pro-rated Senior / PWD room math"],
  },
  {
    tier: "B", name: "Package B", monthly: 3490, annualMonthly: 2965, rooms: 25, properties: 1, storageGb: 50,
    seats: "Unlimited staff",
    features: ["Everything in A", "Airbnb / Agoda / Booking.com iCal sync", "Room folio (VELTY Dine tab sync)", "Daily Google Drive backup"],
  },
  {
    tier: "C", name: "Package C", monthly: 7490, annualMonthly: 6365, rooms: 75, properties: 2, storageGb: 150,
    seats: "Unlimited staff",
    features: ["Everything in B", "Up to 2 properties", "Real-time Google Drive sync", "DOT & LGU monthly occupancy reports"],
  },
];

export const ADD_ONS = [
  { id: "ical_sync", label: "OTA iCal Sync (Package A)", monthly: 390 },
  { id: "dot_reports", label: "DOT Tourism Reports", monthly: 290 },
  { id: "extra_room_blocks", label: "+10 Extra Rooms", monthly: 490 },
  { id: "sms_credits", label: "Prepaid SMS gate / check-in alerts (500 credits)", oneTime: 500 },
] as const;

export function packageFor(tier: Tier): Package {
  return PACKAGES.find((p) => p.tier === tier) ?? PACKAGES[0];
}

/** Annual price per month: 15% off, rounded down to ₱5. */
export function annualMonthlyPrice(monthly: number): number {
  return Math.floor((monthly * 0.85) / 5) * 5;
}

/** What one payment covers: a month, or twelve months at the annual rate. */
export function amountDue(tier: Tier, cycle: Cycle): number {
  const p = packageFor(tier);
  return cycle === "annual" ? p.annualMonthly * 12 : p.monthly;
}
