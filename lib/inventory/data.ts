import "server-only";

import { randomBytes } from "node:crypto";

import type { PlatformAdmin } from "@/lib/admin/auth";
import { checkClinicRoute } from "@/lib/cloudflare/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createInventoryAdminClient, isInventoryConnected } from "./client";
import { INVENTORY_BUSINESS_NAMES, INVENTORY_PLANS, isReservedStoreSlug, type InventoryBusinessType, type InventoryTier } from "./plans";

/**
 * Control panel data layer for VELTY Inventory stores. Supabase: the Inventory
 * project's service-role client (stores, store_members, upgrade_requests from
 * velty-inventory's velty_inventory_init.sql), only ever called after
 * requirePlatformAdmin(). Demo admin: an in-memory list of sample stores.
 */

const GIB = 1024 ** 3;

export type StoreRole = "owner" | "pharmacist" | "cashier";

export type InventoryStore = {
  id: string;
  slug: string;
  name: string;
  address: string | null;
  tin: string | null;
  fda_lto_number: string | null;
  /** 'pharmacy' | 'retail'; missing until velty_inventory_types.sql has run (treat as pharmacy). */
  business_type?: string | null;
  plan_tier: string;
  max_counters: number;
  max_branches: number;
  storage_used_bytes: number;
  storage_limit_bytes: number;
  has_logbook_export: boolean;
  has_google_drive: boolean;
  assigned_rep_id: string | null;
  receipt_seq: number;
  created_at: string;
};

export type StoreMember = {
  id: string;
  store_id: string;
  user_id: string;
  role: StoreRole;
  full_name: string | null;
  prc_number: string | null;
  is_active: boolean;
  created_at: string;
  email?: string | null;
};

export type StoreUpgradeRequest = {
  id: string;
  store_id: string;
  requested_by: string;
  requested_tier: "growth" | "multibranch" | "logbook_addon";
  payment_reference: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
};

export type StoreListItem = InventoryStore & { members: number; pendingUpgrades: number };

export type StoreDetail = { store: InventoryStore; members: StoreMember[]; requests: StoreUpgradeRequest[] };

export type InventoryResult =
  | { ok: true; message: string; id?: string; tempPassword?: string }
  | { ok: false; message: string };

/** null: the panel is signed in with Supabase but the Inventory project is not connected yet. */
export function inventorySource(admin: PlatformAdmin): "demo" | "supabase" | null {
  if (admin.mode === "demo") return "demo";
  return isInventoryConnected() ? "supabase" : null;
}

const NOT_CONNECTED: InventoryResult = {
  ok: false,
  message: "VELTY Inventory is not connected. Set INVENTORY_SUPABASE_URL and INVENTORY_SUPABASE_SERVICE_ROLE_KEY.",
};

// -----------------------------------------------------------------------------
// Demo stores (VELTY staff demo login only)
// -----------------------------------------------------------------------------

type DemoState = { stores: InventoryStore[]; members: StoreMember[]; requests: StoreUpgradeRequest[] };
const KEY = "__veltyDemoInventoryStores";
const holder = globalThis as unknown as Record<string, DemoState | undefined>;

function demoStore(id: string, slug: string, name: string, tier: InventoryTier, extra: Partial<InventoryStore> = {}): InventoryStore {
  const plan = INVENTORY_PLANS[tier];
  return {
    id, slug, name, address: null, tin: null, fda_lto_number: null, business_type: "pharmacy", plan_tier: tier,
    max_counters: plan.maxCounters, max_branches: plan.maxBranches, storage_used_bytes: 0,
    storage_limit_bytes: plan.storageLimitBytes, has_logbook_export: false, has_google_drive: plan.googleDrive,
    assigned_rep_id: null, receipt_seq: 0, created_at: "2026-12-01T00:00:00.000Z", ...extra,
  };
}

function demo(): DemoState {
  holder[KEY] ??= {
    stores: [
      demoStore("00000000-0000-4000-8000-0000000051a1", "botika-a", "Botika ni Aling Nena", "starter", {
        address: "Rizal St., San Fernando, La Union", storage_used_bytes: 1.2 * GIB, receipt_seq: 1842,
      }),
      demoStore("00000000-0000-4000-8000-0000000051b2", "farmacia-b", "Farmacia Bautista", "growth", {
        address: "MacArthur Hwy., Angeles City, Pampanga", storage_used_bytes: 3.4 * GIB, receipt_seq: 9310,
      }),
      demoStore("00000000-0000-4000-8000-0000000051c3", "tindahan-c", "Tindahan ni Mang Ben", "starter", {
        business_type: "retail", address: "Poblacion, Guagua, Pampanga", storage_used_bytes: 0.4 * GIB, receipt_seq: 612,
      }),
    ],
    members: [
      { id: "00000000-0000-4000-8000-0000000052a1", store_id: "00000000-0000-4000-8000-0000000051a1", user_id: "demo-owner-a", role: "owner", full_name: "Nena Reyes", prc_number: null, is_active: true, created_at: "2026-12-01T00:00:00.000Z", email: "owner@botika-a.demo" },
      { id: "00000000-0000-4000-8000-0000000052b1", store_id: "00000000-0000-4000-8000-0000000051b2", user_id: "demo-owner-b", role: "owner", full_name: "Carlo Bautista", prc_number: null, is_active: true, created_at: "2026-12-01T00:00:00.000Z", email: "owner@farmacia-b.demo" },
      { id: "00000000-0000-4000-8000-0000000052c1", store_id: "00000000-0000-4000-8000-0000000051c3", user_id: "demo-owner-c", role: "owner", full_name: "Ben Dizon", prc_number: null, is_active: true, created_at: "2026-12-03T00:00:00.000Z", email: "owner@tindahan-c.demo" },
      { id: "00000000-0000-4000-8000-0000000052b2", store_id: "00000000-0000-4000-8000-0000000051b2", user_id: "demo-rph-b", role: "pharmacist", full_name: "Liza Santos, RPh", prc_number: "0123456", is_active: true, created_at: "2026-12-02T00:00:00.000Z", email: "rph@farmacia-b.demo" },
    ],
    requests: [
      { id: "00000000-0000-4000-8000-0000000053a1", store_id: "00000000-0000-4000-8000-0000000051a1", requested_by: "demo-owner-a", requested_tier: "logbook_addon", payment_reference: "QRPH-20261209-0042", status: "pending", created_at: "2026-12-09T03:00:00.000Z" },
    ],
  };
  return holder[KEY];
}

// -----------------------------------------------------------------------------
// Reads
// -----------------------------------------------------------------------------

export async function listStores(admin: PlatformAdmin): Promise<StoreListItem[]> {
  const source = inventorySource(admin);
  if (!source) return [];
  if (source === "demo") {
    const state = demo();
    return state.stores.map((store) => withCounts(store, state.members, state.requests));
  }
  const db = createInventoryAdminClient();
  const [stores, members, requests] = await Promise.all([
    db.from("stores").select("*").order("created_at"),
    db.from("store_members").select("store_id, is_active"),
    db.from("upgrade_requests").select("store_id, status").eq("status", "pending"),
  ]);
  if (stores.error) throw new Error(stores.error.message);
  return ((stores.data ?? []) as InventoryStore[]).map((store) =>
    withCounts(store, (members.data ?? []) as StoreMember[], (requests.data ?? []) as StoreUpgradeRequest[]),
  );
}

function withCounts(store: InventoryStore, members: Pick<StoreMember, "store_id" | "is_active">[], requests: Pick<StoreUpgradeRequest, "store_id" | "status">[]): StoreListItem {
  return {
    ...store,
    storage_used_bytes: Number(store.storage_used_bytes),
    storage_limit_bytes: Number(store.storage_limit_bytes),
    members: members.filter((m) => m.store_id === store.id && m.is_active).length,
    pendingUpgrades: requests.filter((r) => r.store_id === store.id && r.status === "pending").length,
  };
}

export async function getStore(admin: PlatformAdmin, storeId: string): Promise<StoreDetail | null> {
  const source = inventorySource(admin);
  if (!source || !UUID.test(storeId)) return null;
  if (source === "demo") {
    const state = demo();
    const store = state.stores.find((s) => s.id === storeId);
    if (!store) return null;
    return {
      store,
      members: state.members.filter((m) => m.store_id === storeId),
      requests: state.requests.filter((r) => r.store_id === storeId).toReversed(),
    };
  }
  const db = createInventoryAdminClient();
  const [store, members, requests] = await Promise.all([
    db.from("stores").select("*").eq("id", storeId).maybeSingle(),
    db.from("store_members").select("*").eq("store_id", storeId).order("created_at"),
    db.from("upgrade_requests").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).limit(50),
  ]);
  if (store.error) throw new Error(store.error.message);
  if (!store.data) return null;
  const rows = (members.data ?? []) as StoreMember[];
  const emails = await Promise.all(
    rows.map(async (m) => (await db.auth.admin.getUserById(m.user_id)).data.user?.email ?? null),
  );
  const row = store.data as InventoryStore;
  return {
    store: { ...row, storage_used_bytes: Number(row.storage_used_bytes), storage_limit_bytes: Number(row.storage_limit_bytes) },
    members: rows.map((m, i) => ({ ...m, email: emails[i] })),
    requests: (requests.data ?? []) as StoreUpgradeRequest[],
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// -----------------------------------------------------------------------------
// New store + first owner
// -----------------------------------------------------------------------------

export type NewStoreInput = {
  name: string;
  slug: string;
  tier: InventoryTier;
  businessType: InventoryBusinessType;
  address: string | null;
  ownerEmail: string;
  ownerName: string | null;
};

/** Long enough to be safe, readable enough to read out to the owner once. */
function tempPassword(): string {
  return `Velty-${randomBytes(9).toString("base64url")}`;
}

/** Why <slug>.veltysolutions.com can't be this store, or null when it is free. */
async function slugProblem(slug: string): Promise<string | null> {
  if (isReservedStoreSlug(slug)) return `“${slug}” is reserved. Pick another web address.`;
  // Clinics share the same <name>.veltysolutions.com addresses.
  if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const { data } = await createAdminClient().from("clinics").select("id").eq("slug", slug).maybeSingle();
    if (data) return "A VELTY Care clinic already uses that web address.";
  }
  // Any route of its own (a clinic, a VELTYStudio studio) wins over the Inventory wildcard route.
  const route = await checkClinicRoute(slug);
  if (route.status === "taken" || route.status === "exists") {
    return "That web address already points to another VELTY app on Cloudflare.";
  }
  return null;
}

export async function createStore(admin: PlatformAdmin, input: NewStoreInput): Promise<InventoryResult> {
  const source = inventorySource(admin);
  if (!source) return NOT_CONNECTED;
  const problem = await slugProblem(input.slug);
  if (problem) return { ok: false, message: problem };
  const plan = INVENTORY_PLANS[input.tier];
  const row = {
    slug: input.slug,
    name: input.name,
    address: input.address,
    business_type: input.businessType,
    plan_tier: input.tier,
    max_counters: plan.maxCounters,
    max_branches: plan.maxBranches,
    storage_limit_bytes: plan.storageLimitBytes,
    has_logbook_export: false,
    has_google_drive: plan.googleDrive,
  };

  if (source === "demo") {
    const state = demo();
    if (state.stores.some((s) => s.slug === input.slug)) return { ok: false, message: "Another store already uses that web address." };
    const id = crypto.randomUUID();
    state.stores.push(demoStore(id, input.slug, input.name, input.tier, { business_type: input.businessType, address: input.address, created_at: new Date().toISOString() }));
    state.members.push({ id: crypto.randomUUID(), store_id: id, user_id: crypto.randomUUID(), role: "owner", full_name: input.ownerName, prc_number: null, is_active: true, created_at: new Date().toISOString(), email: input.ownerEmail });
    return { ok: true, id, message: `${input.name} is set up. Demo: no account was created.`, tempPassword: "demo-only" };
  }

  const db = createInventoryAdminClient();
  const owner = await ownerAccount(db, input.ownerEmail, input.ownerName);
  if (!owner.ok) return owner;

  const { data: store, error } = await db.from("stores").insert(row).select("id").single();
  if (error || !store) {
    return {
      ok: false,
      message:
        error?.code === "23505"
          ? "Another store already uses that web address."
          : isMissingBusinessType(error)
            ? MISSING_BUSINESS_TYPE
            : "The store could not be created.",
    };
  }
  const { error: memberError } = await db
    .from("store_members")
    .insert({ store_id: store.id, user_id: owner.userId, role: "owner", full_name: input.ownerName, is_active: true });
  if (memberError) {
    await db.from("stores").delete().eq("id", store.id);
    return { ok: false, message: "The owner could not be added, so the store was not created." };
  }
  return {
    ok: true,
    id: store.id,
    tempPassword: owner.tempPassword,
    message: owner.tempPassword
      ? `${input.name} is set up. Give the owner their temporary password.`
      : `${input.name} is set up. ${input.ownerEmail} already had a VELTY Inventory account and signs in with it.`,
  };
}

type Db = ReturnType<typeof createInventoryAdminClient>;

/**
 * The store app signs in with email + password only, so a new owner gets a
 * confirmed account with a temporary password shown once to VELTY staff.
 */
async function ownerAccount(db: Db, email: string, name: string | null): Promise<{ ok: true; userId: string; tempPassword?: string } | { ok: false; message: string }> {
  for (let page = 1; page <= 20; page++) {
    const { data: list } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    const found = list?.users.find((user) => user.email?.toLowerCase() === email);
    if (found) return { ok: true, userId: found.id };
    if (!list || list.users.length < 1000) break;
  }
  const password = tempPassword();
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: name ? { full_name: name } : undefined,
  });
  if (!data?.user) return { ok: false, message: error?.message ?? "The owner's account could not be created." };
  return { ok: true, userId: data.user.id, tempPassword: password };
}

// -----------------------------------------------------------------------------
// Package & limits
// -----------------------------------------------------------------------------

export type StorePackageInput = {
  storeId: string;
  tier: InventoryTier;
  maxCounters: number;
  maxBranches: number;
  storageLimitBytes: number;
  logbookAddon: boolean;
  googleDrive: boolean;
};

export async function updateStorePackage(admin: PlatformAdmin, input: StorePackageInput): Promise<InventoryResult> {
  const source = inventorySource(admin);
  if (!source) return NOT_CONNECTED;
  const patch = {
    plan_tier: input.tier,
    max_counters: input.maxCounters,
    max_branches: input.maxBranches,
    storage_limit_bytes: input.storageLimitBytes,
    // Included in B and C; an add-on only on A.
    has_logbook_export: INVENTORY_PLANS[input.tier].logbookIncluded ? false : input.logbookAddon,
    has_google_drive: input.googleDrive,
  };
  if (source === "demo") {
    const store = demo().stores.find((s) => s.id === input.storeId);
    if (!store) return { ok: false, message: "Store not found." };
    if (patch.storage_limit_bytes < store.storage_used_bytes) return { ok: false, message: "The storage limit is below what the store already uses." };
    Object.assign(store, patch);
    return { ok: true, message: "Package saved." };
  }
  const db = createInventoryAdminClient();
  const { data: current } = await db.from("stores").select("storage_used_bytes").eq("id", input.storeId).maybeSingle();
  if (!current) return { ok: false, message: "Store not found." };
  if (patch.storage_limit_bytes < Number(current.storage_used_bytes)) {
    return { ok: false, message: "The storage limit is below what the store already uses." };
  }
  const { error } = await db.from("stores").update(patch).eq("id", input.storeId);
  return error ? { ok: false, message: "The package could not be saved." } : { ok: true, message: "Package saved." };
}

// -----------------------------------------------------------------------------
// Business type
// -----------------------------------------------------------------------------

const MISSING_BUSINESS_TYPE =
  "The Inventory database has no business type yet. Run velty-inventory's velty_inventory_types.sql migration first.";

/** PostgREST / Postgres errors for a stores.business_type column that isn't there yet. */
function isMissingBusinessType(error: { code?: string; message?: string } | null): boolean {
  return Boolean(error && (error.code === "PGRST204" || error.code === "42703") && error.message?.includes("business_type"));
}

/** Switches a store between pharmacy and retail. Stock, FEFO and sales are the same for both. */
export async function updateStoreBusinessType(admin: PlatformAdmin, storeId: string, businessType: InventoryBusinessType): Promise<InventoryResult> {
  const source = inventorySource(admin);
  if (!source) return NOT_CONNECTED;
  if (!UUID.test(storeId)) return { ok: false, message: "Store not found." };
  const message = `Saved. The store now runs as ${INVENTORY_BUSINESS_NAMES[businessType].name.toLowerCase()}.`;
  if (source === "demo") {
    const store = demo().stores.find((s) => s.id === storeId);
    if (!store) return { ok: false, message: "Store not found." };
    store.business_type = businessType;
    return { ok: true, message };
  }
  const { data, error } = await createInventoryAdminClient()
    .from("stores")
    .update({ business_type: businessType })
    .eq("id", storeId)
    .select("id");
  if (error) return { ok: false, message: isMissingBusinessType(error) ? MISSING_BUSINESS_TYPE : "The business type could not be saved." };
  if (!data?.length) return { ok: false, message: "Store not found." };
  return { ok: true, message };
}

// -----------------------------------------------------------------------------
// Upgrade requests (filed by the store's QR Ph upgrade modal)
// -----------------------------------------------------------------------------

export async function decideUpgradeRequest(admin: PlatformAdmin, requestId: string, approve: boolean): Promise<InventoryResult> {
  const source = inventorySource(admin);
  if (!source) return NOT_CONNECTED;
  if (!UUID.test(requestId)) return { ok: false, message: "Request not found." };

  let request: StoreUpgradeRequest | undefined;
  let store: InventoryStore | undefined;
  const db = source === "supabase" ? createInventoryAdminClient() : null;
  if (db) {
    request = ((await db.from("upgrade_requests").select("*").eq("id", requestId).maybeSingle()).data ?? undefined) as StoreUpgradeRequest | undefined;
    if (request) store = ((await db.from("stores").select("*").eq("id", request.store_id).maybeSingle()).data ?? undefined) as InventoryStore | undefined;
  } else {
    request = demo().requests.find((r) => r.id === requestId);
    store = demo().stores.find((s) => s.id === request?.store_id);
  }
  if (!request || !store) return { ok: false, message: "Request not found." };
  if (request.status !== "pending") return { ok: false, message: "This request was already handled." };

  const patch: Partial<InventoryStore> = {};
  if (approve) {
    if (request.requested_tier === "logbook_addon") {
      patch.has_logbook_export = true;
    } else {
      const plan = INVENTORY_PLANS[request.requested_tier];
      // Never lower limits that staff raised by hand.
      patch.plan_tier = plan.tier;
      patch.max_counters = Math.max(store.max_counters, plan.maxCounters);
      patch.max_branches = Math.max(store.max_branches, plan.maxBranches);
      patch.storage_limit_bytes = Math.max(Number(store.storage_limit_bytes), plan.storageLimitBytes);
      patch.has_logbook_export = false;
      patch.has_google_drive = store.has_google_drive || plan.googleDrive;
    }
  }
  const status = approve ? "approved" : "rejected";

  if (db) {
    // Claim the request first so two staff can't apply it twice.
    const { data: claimed } = await db.from("upgrade_requests").update({ status }).eq("id", requestId).eq("status", "pending").select("id");
    if (!claimed?.length) return { ok: false, message: "This request was already handled." };
    if (approve) {
      const { error } = await db.from("stores").update(patch).eq("id", store.id);
      if (error) {
        await db.from("upgrade_requests").update({ status: "pending" }).eq("id", requestId);
        return { ok: false, message: "The store could not be upgraded. The request is still pending." };
      }
    }
  } else {
    request.status = status;
    Object.assign(store, patch);
  }
  return { ok: true, message: approve ? "Approved and applied to the store." : "Request declined." };
}

// -----------------------------------------------------------------------------
// Members
// -----------------------------------------------------------------------------

export async function setStoreMemberActive(admin: PlatformAdmin, memberId: string, active: boolean): Promise<InventoryResult> {
  const source = inventorySource(admin);
  if (!source) return NOT_CONNECTED;
  if (!UUID.test(memberId)) return { ok: false, message: "Member not found." };
  const db = source === "supabase" ? createInventoryAdminClient() : null;
  let members: StoreMember[];
  if (db) {
    const { data: target } = await db.from("store_members").select("store_id").eq("id", memberId).maybeSingle();
    if (!target) return { ok: false, message: "Member not found." };
    members = ((await db.from("store_members").select("*").eq("store_id", target.store_id)).data ?? []) as StoreMember[];
  } else {
    const storeId = demo().members.find((m) => m.id === memberId)?.store_id;
    members = demo().members.filter((m) => m.store_id === storeId);
  }
  const member = members.find((m) => m.id === memberId);
  if (!member) return { ok: false, message: "Member not found." };
  if (!active && member.role === "owner" && member.is_active) {
    const owners = members.filter((m) => m.role === "owner" && m.is_active).length;
    if (owners <= 1) return { ok: false, message: "Keep at least one active owner on the store." };
  }
  if (db) {
    const { error } = await db.from("store_members").update({ is_active: active }).eq("id", memberId);
    if (error) return { ok: false, message: "The member could not be updated." };
  } else {
    member.is_active = active;
  }
  return { ok: true, message: active ? "Member can sign in again." : "Member can no longer sign in to the store." };
}

/** True when a VELTY Inventory store already uses <slug>.veltysolutions.com (clinic sign-up checks this). */
export async function isStoreSlugUsed(slug: string): Promise<boolean> {
  if (!isInventoryConnected()) return false;
  const { data } = await createInventoryAdminClient().from("stores").select("id").eq("slug", slug).maybeSingle();
  return Boolean(data);
}
