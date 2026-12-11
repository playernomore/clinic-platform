"use server";

import { revalidatePath } from "next/cache";

import { requirePlatformAdmin } from "@/lib/admin/auth";
import {
  PRICE_TIERS,
  parsePeso,
  saveAddonPrices,
  saveProductPrices,
  type AddonProduct,
  type Price,
  type PriceProduct,
} from "@/lib/prices";

export type PriceFormState = { status: "idle" | "ok" | "error"; message?: string; at?: number };

const done = (status: "ok" | "error", message: string): PriceFormState => ({ status, message, at: Date.now() });
const isPriceProduct = (v: unknown): v is PriceProduct => v === "care" || v === "studio" || v === "erp";
const isAddonProduct = (v: unknown): v is AddonProduct => isPriceProduct(v) || v === "all";

/** Plan prices of one app: monthly and yearly-per-month for each tier. */
export async function savePlanPricesAction(_prev: PriceFormState, form: FormData): Promise<PriceFormState> {
  const admin = await requirePlatformAdmin();
  if (admin.mode === "demo") return done("error", "This is the demo Control Panel, so prices can't be changed.");
  const product = form.get("product");
  if (!isPriceProduct(product)) return done("error", "Unknown app.");
  const next: Record<string, Price> = {};
  for (const tier of PRICE_TIERS[product] as string[]) {
    const monthly = parsePeso(form.get(`${tier}.monthly`));
    const annual = parsePeso(form.get(`${tier}.annual`));
    if (!monthly || !annual) return done("error", "Enter whole pesos from 1 to 1,000,000 for every price.");
    next[tier] = { monthly, annual };
  }
  const result = await saveProductPrices(product, next, admin.email ?? admin.userId);
  if (!result.ok) return done("error", result.message);
  revalidatePath("/admin", "layout");
  return done("ok", result.changed ? `Saved ${result.changed} plan${result.changed === 1 ? "" : "s"}. Apps and the website pick it up within 5 minutes.` : "No changes.");
}

/** Add-on or service prices of one group. A blank "up to" means one price. */
export async function saveAddonPricesAction(_prev: PriceFormState, form: FormData): Promise<PriceFormState> {
  const admin = await requirePlatformAdmin();
  if (admin.mode === "demo") return done("error", "This is the demo Control Panel, so prices can't be changed.");
  const product = form.get("product");
  if (!isAddonProduct(product)) return done("error", "Unknown group.");
  const next: Record<string, { price: number; priceMax: number | null }> = {};
  for (const code of form.getAll("code").map(String)) {
    const raw = String(form.get(`${code}.price`) ?? "").trim();
    const price = raw === "0" ? 0 : parsePeso(raw);
    if (price === null) return done("error", "Enter whole pesos for every price (0 for free).");
    const maxRaw = String(form.get(`${code}.max`) ?? "").trim();
    const priceMax = maxRaw ? parsePeso(maxRaw) : null;
    if (maxRaw && priceMax === null) return done("error", "Leave “up to” blank or enter whole pesos.");
    next[code] = { price, priceMax };
  }
  const result = await saveAddonPrices(product, next, admin.email ?? admin.userId);
  if (!result.ok) return done("error", result.message);
  revalidatePath("/admin", "layout");
  return done("ok", result.changed ? `Saved ${result.changed} price${result.changed === 1 ? "" : "s"}. Apps and the website pick it up within 5 minutes.` : "No changes.");
}
