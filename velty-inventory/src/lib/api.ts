/**
 * Data access for the screens. Two backends share one interface:
 *  - Supabase (production): RLS-scoped tables + the RPCs in the migration,
 *    and the /api/receipts Pages Function for R2 uploads.
 *  - Demo (no Supabase configured): an in-browser store for sales demos.
 */
import { getSupabase, isDemoMode } from "./supabase";
import { createDemoApi } from "./demo";
import { LogbookLockedError } from "./errors";
import type {
  Batch, Member, NewProductInput, PosSale, Product, ReceiveInput, RxRow, SaleInput, ScPwdRow, SearchResult, Store,
} from "./types";

export interface Session {
  store: Store;
  member: Member;
}

export interface InventoryApi {
  readonly demo: boolean;
  /** null: signed out. Throws when the user is not a member of the store. */
  loadSession(slug: string): Promise<Session | null>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  searchProducts(storeId: string, query: string): Promise<SearchResult[]>;
  completeSale(storeId: string, input: SaleInput): Promise<PosSale>;
  listProducts(storeId: string): Promise<Product[]>;
  listBatches(storeId: string): Promise<Batch[]>;
  openBox(batchId: string): Promise<Batch>;
  createProduct(storeId: string, input: NewProductInput): Promise<Product>;
  uploadInvoice(storeId: string, file: File): Promise<string>;
  openInvoice(key: string): Promise<string>;
  receiveBatch(storeId: string, input: ReceiveInput, invoiceKey: string | null): Promise<Batch>;
  scPwdLogbook(storeId: string, month: string): Promise<ScPwdRow[]>;
  rxLogbook(storeId: string, month: string): Promise<RxRow[]>;
  requestUpgrade(storeId: string, tier: string, reference: string): Promise<void>;
}

export { LogbookLockedError };

function fail(error: { message: string } | null): void {
  if (!error) return;
  if (error.message === "LOGBOOK_LOCKED") throw new LogbookLockedError();
  throw new Error(error.message);
}

function createSupabaseApi(): InventoryApi {
  const sb = getSupabase()!;

  async function token(): Promise<string> {
    const { data } = await sb.auth.getSession();
    if (!data.session) throw new Error("Please sign in again.");
    return data.session.access_token;
  }

  return {
    demo: false,
    async loadSession(slug) {
      const { data: auth } = await sb.auth.getUser();
      if (!auth.user) return null;
      const { data: store, error } = await sb.from("stores").select("*").eq("slug", slug).maybeSingle();
      fail(error);
      if (!store) throw new Error(`You are not a member of “${slug}”.`);
      const { data: member, error: mErr } = await sb
        .from("store_members")
        .select("user_id, role, full_name, prc_number")
        .eq("store_id", store.id)
        .eq("user_id", auth.user.id)
        .eq("is_active", true)
        .maybeSingle();
      fail(mErr);
      if (!member) throw new Error(`You are not a member of “${slug}”.`);
      return { store: store as Store, member: member as Member };
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      fail(error);
    },
    async signOut() {
      await sb.auth.signOut();
    },
    async searchProducts(storeId, query) {
      const { data, error } = await sb.rpc("pos_product_search", { p_store_id: storeId, p_query: query, p_limit: 20 });
      fail(error);
      return (data ?? []) as SearchResult[];
    },
    async completeSale(storeId, input) {
      const { data, error } = await sb.rpc("complete_pos_sale", {
        p_store_id: storeId,
        p_items: input.items,
        p_discount_type: input.discount_type,
        p_osca_pwd_id: input.osca_pwd_id ?? null,
        p_customer_name: input.customer_name ?? null,
        p_payment_method: input.payment_method,
        p_prescriber_name: input.prescriber_name ?? null,
        p_prescriber_license: input.prescriber_license ?? null,
        p_rx_reference: input.rx_reference ?? null,
      });
      fail(error);
      return data as PosSale;
    },
    async listProducts(storeId) {
      const { data, error } = await sb.from("products").select("*").eq("store_id", storeId).order("generic_name");
      fail(error);
      return (data ?? []) as Product[];
    },
    async listBatches(storeId) {
      const { data, error } = await sb
        .from("inventory_batches")
        .select("*")
        .eq("store_id", storeId)
        .or("sealed_boxes.gt.0,loose_pieces.gt.0")
        .order("expiry_date");
      fail(error);
      return (data ?? []) as Batch[];
    },
    async openBox(batchId) {
      const { data, error } = await sb.rpc("open_inventory_box", { p_batch_id: batchId });
      fail(error);
      return data as Batch;
    },
    async createProduct(storeId, input) {
      const { data, error } = await sb.from("products").insert({ ...input, store_id: storeId }).select("*").single();
      fail(error);
      return data as Product;
    },
    async uploadInvoice(storeId, file) {
      const form = new FormData();
      form.set("store_id", storeId);
      form.set("file", file);
      const res = await fetch("/api/receipts", { method: "POST", headers: { Authorization: `Bearer ${await token()}` }, body: form });
      const body = (await res.json().catch(() => ({}))) as { key?: string; error?: string };
      if (!res.ok || !body.key) throw new Error(body.error ?? `Upload failed (${res.status})`);
      return body.key;
    },
    async openInvoice(key) {
      const res = await fetch(`/api/receipts?key=${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${await token()}` } });
      if (!res.ok) throw new Error(`Could not open the receipt (${res.status})`);
      return URL.createObjectURL(await res.blob());
    },
    async receiveBatch(storeId, input, invoiceKey) {
      const { data, error } = await sb
        .from("inventory_batches")
        .insert({ ...input, store_id: storeId, supplier_invoice_r2_key: invoiceKey })
        .select("*")
        .single();
      fail(error);
      return data as Batch;
    },
    async scPwdLogbook(storeId, month) {
      const { data, error } = await sb.rpc("scpwd_logbook", { p_store_id: storeId, p_month: `${month}-01` });
      fail(error);
      return (data ?? []) as ScPwdRow[];
    },
    async rxLogbook(storeId, month) {
      const { data, error } = await sb.rpc("rx_logbook", { p_store_id: storeId, p_month: `${month}-01` });
      fail(error);
      return (data ?? []) as RxRow[];
    },
    async requestUpgrade(storeId, tier, reference) {
      const { data: auth } = await sb.auth.getUser();
      const { error } = await sb.from("upgrade_requests").insert({
        store_id: storeId,
        requested_by: auth.user?.id,
        requested_tier: tier,
        payment_reference: reference || null,
      });
      fail(error);
    },
  };
}

let api: InventoryApi | undefined;
export function getApi(): InventoryApi {
  api ??= isDemoMode() ? createDemoApi() : createSupabaseApi();
  return api;
}
