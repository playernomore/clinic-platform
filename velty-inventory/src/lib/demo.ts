/**
 * In-browser demo store (used when Supabase is not configured or
 * VITE_DEMO_MODE=true). Same rules as the SQL RPCs: FEFO, expired lots locked,
 * loose pieces before opening boxes, all-or-nothing sales, Senior/PWD math.
 * Data lives in localStorage; nothing leaves the browser.
 */
import type { InventoryApi } from "./api";
import { LogbookLockedError } from "./errors";
import { computeSaleTotals } from "./discount";
import { addDays, manilaToday } from "./expiry";
import { allocateFefo } from "./fefo";
import { hasLogbookAccess } from "./plans";
import type { Batch, Member, PosSale, Product, SaleItem, Store } from "./types";

const KEY = "velty-inventory-demo-v1";
const STORE_ID = "demo-store";

interface DemoData {
  store: Store;
  member: Member;
  signedIn: boolean;
  products: Product[];
  batches: Batch[];
  sales: PosSale[];
  files: Record<string, string>;
}

function product(id: string, sku: string, brand: string, generic: string, form: string, unit: string, perBox: number,
  piece: number, box: number, opts: Partial<Product> = {}): Product {
  return {
    id, store_id: STORE_ID, sku, barcode: sku, brand_name: brand, generic_name: generic, dosage_form: form,
    unit_name: unit, tablets_per_box: perBox, retail_price_per_piece: piece, retail_price_per_box: box,
    is_vat_exempt_eligible: true, requires_rx: false, is_antibiotic: false, reorder_level_pieces: 50, ...opts,
  };
}

function seed(): DemoData {
  const t = manilaToday();
  const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const batch = (id: string, productId: string, lot: string, expiresIn: number, boxes: number, loose: number, cost: number, ageDays: number): Batch => ({
    id, store_id: STORE_ID, product_id: productId, lot_number: lot, expiry_date: addDays(t, expiresIn),
    sealed_boxes: boxes, loose_pieces: loose, cost_per_box: cost, supplier_invoice_r2_key: null, created_at: at(-ageDays),
  });
  return {
    store: {
      id: STORE_ID, slug: "botika-demo", name: "Botika ni Aling Nena (Demo)", address: "123 Rizal Ave., Malolos, Bulacan",
      tin: "000-123-456-000", fda_lto_number: "LTO-3000001234567", plan_tier: "starter", max_counters: 1, max_branches: 1,
      storage_used_bytes: 0, storage_limit_bytes: 10737418240, has_logbook_export: false, has_google_drive: false,
    },
    member: { user_id: "demo-user", role: "owner", full_name: "Nena Santos, RPh", prc_number: "0123456" },
    signedIn: true,
    products: [
      product("p1", "4806507830015", "Biogesic", "Paracetamol 500mg", "tablet", "tablet", 100, 4.5, 400),
      product("p2", "4800361002011", "Neozep Forte", "Phenylephrine + Chlorphenamine + Paracetamol", "tablet", "tablet", 100, 6.25, 575),
      product("p3", "4806502345678", "Amoxil", "Amoxicillin 500mg", "capsule", "capsule", 100, 14, 1250, { requires_rx: true, is_antibiotic: true }),
      product("p4", "4807788112233", "Losartan RiteMED", "Losartan Potassium 50mg", "tablet", "tablet", 30, 9, 255, { requires_rx: true }),
      product("p5", "4801234000017", "Alcohol 70%", "Isopropyl Alcohol 500ml", "bottle", "bottle", 1, 89, 89, { is_vat_exempt_eligible: false }),
    ],
    batches: [
      batch("b1", "p1", "BG24A01", -3, 1, 20, 360, 200),
      batch("b2", "p1", "BG25C14", 45, 2, 37, 360, 60),
      batch("b3", "p1", "BG26F02", 400, 10, 0, 360, 5),
      batch("b4", "p2", "NZ25K09", 210, 4, 12, 520, 30),
      batch("b5", "p3", "AMX25H33", 25, 1, 8, 1100, 90),
      batch("b6", "p3", "AMX26B10", 500, 3, 0, 1100, 3),
      batch("b7", "p4", "LS25L21", 300, 6, 18, 210, 20),
      batch("b8", "p5", "ISO26A07", 700, 24, 0, 70, 10),
    ],
    sales: [],
    files: {},
  };
}

export function createDemoApi(): InventoryApi {
  let data: DemoData = (() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw) as DemoData;
    } catch {
      /* fall through to a fresh seed */
    }
    return seed();
  })();
  const save = () => localStorage.setItem(KEY, JSON.stringify(data));
  const productById = (id: string) => data.products.find((p) => p.id === id);
  const later = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(structuredClone(v)), 80));
  const monthOf = (iso: string) => manilaToday(new Date(iso)).slice(0, 7);

  return {
    demo: true,
    async loadSession() {
      return data.signedIn ? later({ store: data.store, member: data.member }) : null;
    },
    async signIn() {
      data.signedIn = true;
      save();
    },
    async signOut() {
      data = seed();
      data.signedIn = false;
      save();
    },
    async searchProducts(_storeId, query) {
      const q = query.trim().toLowerCase();
      const today = manilaToday();
      const rows = data.products
        .filter((p) => !q || p.sku === q || p.barcode === q || p.generic_name.toLowerCase().includes(q) || (p.brand_name ?? "").toLowerCase().includes(q))
        .map((p) => {
          const live = data.batches
            .filter((b) => b.product_id === p.id && b.expiry_date > today)
            .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date) || a.created_at.localeCompare(b.created_at));
          const fefo = live.find((b) => b.sealed_boxes > 0 || b.loose_pieces > 0) ?? null;
          return {
            product_id: p.id, sku: p.sku, barcode: p.barcode, brand_name: p.brand_name, generic_name: p.generic_name,
            dosage_form: p.dosage_form, unit_name: p.unit_name, tablets_per_box: p.tablets_per_box,
            retail_price_per_piece: p.retail_price_per_piece, retail_price_per_box: p.retail_price_per_box,
            is_vat_exempt_eligible: p.is_vat_exempt_eligible, requires_rx: p.requires_rx, is_antibiotic: p.is_antibiotic,
            fefo_batch_id: fefo?.id ?? null, fefo_lot_number: fefo?.lot_number ?? null, fefo_expiry_date: fefo?.expiry_date ?? null,
            fefo_loose_pieces: fefo?.loose_pieces ?? null, fefo_sealed_boxes: fefo?.sealed_boxes ?? null,
            available_pieces: live.reduce((s, b) => s + b.loose_pieces + b.sealed_boxes * p.tablets_per_box, 0),
            available_boxes: live.reduce((s, b) => s + b.sealed_boxes, 0),
          };
        });
      return later(rows.slice(0, 20));
    },
    async completeSale(_storeId, input) {
      if (input.items.length === 0) throw new Error("The cart is empty");
      if (input.discount_type !== "none" && (!input.osca_pwd_id?.trim() || !input.customer_name?.trim())) {
        throw new Error("Senior Citizen / PWD discount needs the OSCA/PWD ID number and customer name");
      }
      const today = manilaToday();
      // Work on a copy so a shortfall leaves stock untouched (all or nothing).
      const batches = structuredClone(data.batches);
      const items: SaleItem[] = [];
      let hasRx = false;
      for (const line of input.items) {
        const p = productById(line.product_id);
        if (!p) throw new Error("Product not found");
        const price = line.unit === "box" ? p.retail_price_per_box : p.retail_price_per_piece;
        if (price === null) throw new Error(`No ${line.unit} price set for ${p.brand_name ?? p.generic_name}`);
        const own = batches.filter((b) => b.product_id === p.id);
        const { allocations, updated } = allocateFefo(own, p.tablets_per_box, line.quantity, line.unit, today, p.brand_name ?? p.generic_name);
        for (const b of batches) Object.assign(b, updated.get(b.id) ?? {});
        hasRx ||= p.requires_rx || p.is_antibiotic;
        items.push({
          product_id: p.id, sku: p.sku, brand_name: p.brand_name, generic_name: p.generic_name, dosage_form: p.dosage_form,
          unit: line.unit, unit_name: p.unit_name, quantity: line.quantity,
          pieces: line.unit === "box" ? line.quantity * p.tablets_per_box : line.quantity,
          unit_price: price, line_total: (line.quantity * Math.round(price * 100)) / 100,
          is_vat_exempt_eligible: p.is_vat_exempt_eligible, requires_rx: p.requires_rx, is_antibiotic: p.is_antibiotic, batches: allocations,
        });
      }
      if (hasRx && !input.prescriber_name?.trim()) throw new Error("Prescription items need the prescribing doctor's name for the Rx logbook");
      const totals = computeSaleTotals(
        items.map((i) => ({ quantity: i.quantity, unitPrice: i.unit_price, isVatExemptEligible: i.is_vat_exempt_eligible })),
        input.discount_type,
      );
      const sale: PosSale = {
        id: crypto.randomUUID(), store_id: STORE_ID, receipt_no: `OR-${String(data.sales.length + 1).padStart(8, "0")}`,
        cashier_id: data.member.user_id, items, gross_amount: totals.gross, vat_exempt_deduction: totals.vatExemptDeduction,
        sc_pwd_discount: totals.scPwdDiscount, net_payable: totals.netPayable, discount_type: input.discount_type,
        osca_pwd_id: input.osca_pwd_id?.trim() || null, customer_name: input.customer_name?.trim() || null,
        payment_method: input.payment_method, prescriber_name: input.prescriber_name?.trim() || null,
        prescriber_license: input.prescriber_license?.trim() || null, rx_reference: input.rx_reference?.trim() || null,
        created_at: new Date().toISOString(),
      };
      data.batches = batches;
      data.sales.push(sale);
      save();
      return later(sale);
    },
    async listProducts() {
      return later([...data.products].sort((a, b) => a.generic_name.localeCompare(b.generic_name)));
    },
    async listBatches() {
      return later(data.batches.filter((b) => b.sealed_boxes > 0 || b.loose_pieces > 0).sort((a, b) => a.expiry_date.localeCompare(b.expiry_date)));
    },
    async openBox(batchId) {
      const b = data.batches.find((x) => x.id === batchId);
      if (!b) throw new Error("Batch not found");
      if (b.sealed_boxes <= 0) throw new Error(`No sealed boxes left in lot ${b.lot_number}`);
      b.sealed_boxes -= 1;
      b.loose_pieces += productById(b.product_id)!.tablets_per_box;
      save();
      return later(b);
    },
    async createProduct(_storeId, input) {
      if (data.products.some((p) => p.sku === input.sku)) throw new Error(`SKU ${input.sku} already exists`);
      const p: Product = { ...input, id: crypto.randomUUID(), store_id: STORE_ID };
      data.products.push(p);
      save();
      return later(p);
    },
    async uploadInvoice(_storeId, file) {
      if (file.size > 2_000_000) throw new Error("Demo mode keeps files in this browser; pick one under 2 MB.");
      const url = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
      });
      const key = `stores/${STORE_ID}/receipts/${manilaToday().slice(0, 7)}/${crypto.randomUUID()}`;
      data.files[key] = url;
      data.store.storage_used_bytes += file.size;
      save();
      return key;
    },
    async openInvoice(key) {
      const url = data.files[key];
      if (!url) throw new Error("File not found");
      return url;
    },
    async receiveBatch(_storeId, input, invoiceKey) {
      const b: Batch = { ...input, id: crypto.randomUUID(), store_id: STORE_ID, supplier_invoice_r2_key: invoiceKey, created_at: new Date().toISOString() };
      data.batches.push(b);
      save();
      return later(b);
    },
    async scPwdLogbook(_storeId, month) {
      if (!hasLogbookAccess(data.store)) throw new LogbookLockedError();
      return later(
        data.sales
          .filter((s) => s.discount_type !== "none" && monthOf(s.created_at) === month)
          .map((s) => ({
            sold_at: s.created_at, receipt_no: s.receipt_no, discount_type: s.discount_type, customer_name: s.customer_name,
            osca_pwd_id: s.osca_pwd_id, items_summary: s.items.map((i) => `${i.brand_name ?? i.generic_name} x${i.quantity} ${i.unit}`).join("; "),
            gross_amount: s.gross_amount, vat_exempt_deduction: s.vat_exempt_deduction, sc_pwd_discount: s.sc_pwd_discount,
            net_payable: s.net_payable, cashier_name: data.member.full_name,
          })),
      );
    },
    async rxLogbook(_storeId, month) {
      if (!hasLogbookAccess(data.store)) throw new LogbookLockedError();
      return later(
        data.sales
          .filter((s) => monthOf(s.created_at) === month)
          .flatMap((s) =>
            s.items
              .filter((i) => i.requires_rx || i.is_antibiotic)
              .map((i) => ({
                sold_at: s.created_at, receipt_no: s.receipt_no, customer_name: s.customer_name, prescriber_name: s.prescriber_name,
                prescriber_license: s.prescriber_license, rx_reference: s.rx_reference, generic_name: i.generic_name,
                brand_name: i.brand_name, dosage_form: i.dosage_form, quantity: i.quantity, unit: i.unit, pieces: i.pieces,
                lot_numbers: i.batches.map((b) => `${b.lot_number} (exp ${b.expiry_date})`).join(", "),
                is_antibiotic: i.is_antibiotic, dispensed_by: data.member.full_name, dispenser_prc: data.member.prc_number,
              })),
          ),
      );
    },
    async requestUpgrade(_storeId, tier) {
      // The demo unlocks right away so the logbooks can be shown.
      if (tier === "logbook_addon") data.store.has_logbook_export = true;
      else data.store.plan_tier = tier as Store["plan_tier"];
      save();
    },
  };
}
