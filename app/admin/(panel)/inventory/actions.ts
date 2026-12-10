"use server";

import { revalidatePath } from "next/cache";

import { getPlatformAdmin } from "@/lib/admin/auth";
import { parseEmail, parseName, parseQuotaGb, parseSlug } from "@/lib/admin/validate";
import { createStore, decideUpgradeRequest, setStoreMemberActive, updateStoreBusinessType, updateStorePackage } from "@/lib/inventory/data";
import { INVENTORY_ENABLED } from "@/lib/admin/products";
import { isInventoryBusinessType, isInventoryTier, UNLIMITED_BRANCHES } from "@/lib/inventory/plans";

export type InventoryFormState = {
  status: "idle" | "ok" | "error";
  message?: string;
  storeId?: string;
  tempPassword?: string;
  at?: number;
};

function error(message: string): InventoryFormState {
  return { status: "error", message, at: Date.now() };
}

function optionalText(value: FormDataEntryValue | null, max: number): string | null {
  const text = String(value ?? "").trim();
  return text ? text.slice(0, max) : null;
}

function wholeNumber(raw: FormDataEntryValue | null, label: string, max: number): number | string {
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 && value <= max ? value : `${label} must be 1–${max}.`;
}

const DENIED = "Only VELTY staff can manage VELTY Inventory stores.";

export async function createStoreAction(_prev: InventoryFormState, form: FormData): Promise<InventoryFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error(DENIED);
  if (!INVENTORY_ENABLED) return error("VELTY Inventory is disabled and replaced by VELTY ERP, so no new stores can be added.");
  const name = parseName(form.get("name"), "Store name");
  const slug = parseSlug(form.get("slug"));
  const email = parseEmail(form.get("ownerEmail"));
  const tier = String(form.get("tier") ?? "");
  const businessType = String(form.get("businessType") ?? "");
  if (!name.ok) return error(name.error);
  if (!slug.ok) return error(slug.error);
  if (!email.ok) return error(email.error);
  if (!isInventoryTier(tier)) return error("Pick a package.");
  if (!isInventoryBusinessType(businessType)) return error("Pick the business type.");

  const result = await createStore(admin, {
    name: name.value,
    slug: slug.value,
    tier,
    businessType,
    address: optionalText(form.get("address"), 200),
    ownerEmail: email.value,
    ownerName: optionalText(form.get("ownerName"), 120),
  });
  if (!result.ok) return error(result.message);
  revalidatePath("/admin/inventory");
  // No redirect: the temporary password is shown once, here.
  return { status: "ok", message: result.message, storeId: result.id, tempPassword: result.tempPassword, at: Date.now() };
}

export async function updateStorePackageAction(_prev: InventoryFormState, form: FormData): Promise<InventoryFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error(DENIED);
  const storeId = String(form.get("storeId") ?? "");
  const tier = String(form.get("tier") ?? "");
  if (!isInventoryTier(tier)) return error("Pick a package.");
  const counters = wholeNumber(form.get("maxCounters"), "Counters", 99);
  // 999 = unlimited, as in the store app (Package C).
  const branches = wholeNumber(form.get("maxBranches"), "Branches", UNLIMITED_BRANCHES);
  const storage = parseQuotaGb(form.get("storageGb"));
  if (typeof counters === "string") return error(counters);
  if (typeof branches === "string") return error(branches);
  if (!storage.ok) return error(storage.error);

  const result = await updateStorePackage(admin, {
    storeId,
    tier,
    maxCounters: counters,
    maxBranches: branches,
    storageLimitBytes: storage.value,
    logbookAddon: form.get("logbookAddon") === "on",
    googleDrive: form.get("googleDrive") === "on",
  });
  if (!result.ok) return error(result.message);
  revalidatePath("/admin/inventory");
  revalidatePath(`/admin/inventory/${storeId}`);
  return { status: "ok", message: result.message, at: Date.now() };
}

export async function updateBusinessTypeAction(_prev: InventoryFormState, form: FormData): Promise<InventoryFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error(DENIED);
  const storeId = String(form.get("storeId") ?? "");
  const businessType = String(form.get("businessType") ?? "");
  if (!isInventoryBusinessType(businessType)) return error("Pick the business type.");
  const result = await updateStoreBusinessType(admin, storeId, businessType);
  if (!result.ok) return error(result.message);
  revalidatePath("/admin/inventory");
  revalidatePath(`/admin/inventory/${storeId}`);
  return { status: "ok", message: result.message, at: Date.now() };
}

export async function decideUpgradeAction(_prev: InventoryFormState, form: FormData): Promise<InventoryFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error(DENIED);
  const storeId = String(form.get("storeId") ?? "");
  const result = await decideUpgradeRequest(admin, String(form.get("requestId") ?? ""), form.get("decision") === "approve");
  if (!result.ok) return error(result.message);
  revalidatePath("/admin/inventory");
  revalidatePath(`/admin/inventory/${storeId}`);
  return { status: "ok", message: result.message, at: Date.now() };
}

export async function storeMemberActiveAction(_prev: InventoryFormState, form: FormData): Promise<InventoryFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error(DENIED);
  const storeId = String(form.get("storeId") ?? "");
  const result = await setStoreMemberActive(admin, String(form.get("memberId") ?? ""), form.get("active") === "true");
  if (!result.ok) return error(result.message);
  revalidatePath(`/admin/inventory/${storeId}`);
  return { status: "ok", message: result.message, at: Date.now() };
}
