import { ADDON_UPGRADES, UPGRADE_CATALOG, hasStaffChat, hasTemplates, hasVideoConsult, isUpgradeCode, type UpgradeCode } from "@/lib/plans";
import type { PlanTier } from "@/types/database";

/**
 * 032: the add-on cart. The owner picks several add-ons and pays for all of them
 * with one proof. Pure rules, shared by the browser (cart) and the server (checkout).
 * Done-For-You services stay a request: their price depends on the job.
 */

export const CART_CODES: UpgradeCode[] = ADDON_UPGRADES.map((item) => item.code);
export const MAX_CART_LINES = 20;
export const MAX_STACK = 20;

export type CartLine = { code: UpgradeCode; quantity: number };

export function isCartCode(value: unknown): value is UpgradeCode {
  return isUpgradeCode(value) && (CART_CODES as string[]).includes(value);
}

/** On/off add-ons are bought once; the others stack (extra seats, storage, SMS packs). */
export function maxQuantity(code: UpgradeCode): number {
  return UPGRADE_CATALOG[code].stackable ? MAX_STACK : 1;
}

/** Cleans a cart from the browser: known add-ons only, merged, quantities in range. */
export function normalizeCart(raw: unknown): CartLine[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_CART_LINES) return null;
  const merged = new Map<UpgradeCode, number>();
  for (const entry of raw) {
    const code = (entry as { code?: unknown })?.code;
    const quantity = Number((entry as { quantity?: unknown })?.quantity);
    if (!isCartCode(code) || !Number.isInteger(quantity) || quantity < 1) return null;
    merged.set(code, (merged.get(code) ?? 0) + quantity);
  }
  const lines: CartLine[] = [];
  for (const [code, quantity] of merged) {
    if (quantity > maxQuantity(code)) return null;
    lines.push({ code, quantity });
  }
  // Catalog order, so the invoice reads the same as the page.
  return lines.sort((a, b) => CART_CODES.indexOf(a.code) - CART_CODES.indexOf(b.code));
}

export type ClinicFlags = {
  plan_tier: PlanTier;
  has_dispensary: boolean;
  has_custom_templates: boolean;
  has_audit_logs: boolean;
  has_staff_chat: boolean;
  has_video_consult: boolean;
  reports_addon_enabled: boolean;
  billing_addon_enabled: boolean;
};

/** An on/off add-on the clinic already has (bought, or included in its package). */
export function alreadyOn(code: UpgradeCode, clinic: ClinicFlags): boolean {
  switch (code) {
    case "addon_dispensary":
      return clinic.has_dispensary;
    case "addon_custom_templates":
      return hasTemplates(clinic);
    case "addon_staff_chat":
      return hasStaffChat(clinic);
    case "addon_video_consult":
      return hasVideoConsult(clinic);
    case "addon_audit_logs":
      return clinic.has_audit_logs;
    case "addon_reports":
      return clinic.reports_addon_enabled;
    case "addon_billing":
      return clinic.billing_addon_enabled;
    default:
      return false;
  }
}

export type PricedLine = { code: UpgradeCode; name: string; quantity: number; unitPhp: number; amountPhp: number };
export type PricedCart = { ok: true; lines: PricedLine[]; totalPhp: number } | { ok: false; message: string };

/** Prices a cart with the live price list (priceOf), refusing add-ons the clinic already has. */
export function priceCart(lines: CartLine[], priceOf: (code: UpgradeCode) => number | undefined, clinic: ClinicFlags): PricedCart {
  const priced: PricedLine[] = [];
  for (const line of lines) {
    const item = UPGRADE_CATALOG[line.code];
    if (alreadyOn(line.code, clinic)) return { ok: false, message: `${item.name} is already on. Remove it from your cart.` };
    const unitPhp = priceOf(line.code) ?? item.pricePhp;
    priced.push({
      code: line.code,
      name: item.name,
      quantity: line.quantity,
      unitPhp,
      amountPhp: Math.round(unitPhp * line.quantity * 100) / 100,
    });
  }
  const totalPhp = Math.round(priced.reduce((sum, line) => sum + line.amountPhp, 0) * 100) / 100;
  if (totalPhp <= 0) return { ok: false, message: "Your cart is empty." };
  return { ok: true, lines: priced, totalPhp };
}

/** The add-on's first-month charge label in the cart: "₱990/mo", "₱500 prepaid". */
export function cartPriceNote(code: UpgradeCode): string {
  const type = UPGRADE_CATALOG[code].billingType;
  return type === "recurring" ? "first month" : type === "prepaid" ? "prepaid" : "one-time";
}
