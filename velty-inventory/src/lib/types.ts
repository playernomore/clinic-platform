import type { DiscountType } from "./discount";
import type { Allocation, SaleUnit } from "./fefo";
import type { PlanTier } from "./plans";

export type Role = "owner" | "pharmacist" | "cashier";
export type PaymentMethod = "cash" | "qr_ph" | "gcash" | "maya";

export interface Store {
  id: string;
  slug: string;
  name: string;
  address: string | null;
  tin: string | null;
  fda_lto_number: string | null;
  plan_tier: PlanTier;
  max_counters: number;
  max_branches: number;
  storage_used_bytes: number;
  storage_limit_bytes: number;
  has_logbook_export: boolean;
  has_google_drive: boolean;
}

export interface Member {
  user_id: string;
  role: Role;
  full_name: string | null;
  prc_number: string | null;
}

export interface Product {
  id: string;
  store_id: string;
  sku: string;
  barcode: string | null;
  brand_name: string | null;
  generic_name: string;
  dosage_form: string | null;
  unit_name: string;
  tablets_per_box: number;
  retail_price_per_piece: number | null;
  retail_price_per_box: number | null;
  is_vat_exempt_eligible: boolean;
  requires_rx: boolean;
  is_antibiotic: boolean;
  reorder_level_pieces: number;
}

export interface Batch {
  id: string;
  store_id: string;
  product_id: string;
  lot_number: string;
  expiry_date: string;
  sealed_boxes: number;
  loose_pieces: number;
  cost_per_box: number | null;
  supplier_invoice_r2_key: string | null;
  created_at: string;
}

export interface SearchResult {
  product_id: string;
  sku: string;
  barcode: string | null;
  brand_name: string | null;
  generic_name: string;
  dosage_form: string | null;
  unit_name: string;
  tablets_per_box: number;
  retail_price_per_piece: number | null;
  retail_price_per_box: number | null;
  is_vat_exempt_eligible: boolean;
  requires_rx: boolean;
  is_antibiotic: boolean;
  fefo_batch_id: string | null;
  fefo_lot_number: string | null;
  fefo_expiry_date: string | null;
  fefo_loose_pieces: number | null;
  fefo_sealed_boxes: number | null;
  available_pieces: number;
  available_boxes: number;
}

export interface SaleItem {
  product_id: string;
  sku: string;
  brand_name: string | null;
  generic_name: string;
  dosage_form: string | null;
  unit: SaleUnit;
  unit_name: string;
  quantity: number;
  pieces: number;
  unit_price: number;
  line_total: number;
  is_vat_exempt_eligible: boolean;
  requires_rx: boolean;
  is_antibiotic: boolean;
  batches: Allocation[];
}

export interface PosSale {
  id: string;
  store_id: string;
  receipt_no: string;
  cashier_id: string | null;
  items: SaleItem[];
  gross_amount: number;
  vat_exempt_deduction: number;
  sc_pwd_discount: number;
  net_payable: number;
  discount_type: DiscountType;
  osca_pwd_id: string | null;
  customer_name: string | null;
  payment_method: PaymentMethod;
  prescriber_name: string | null;
  prescriber_license: string | null;
  rx_reference: string | null;
  created_at: string;
}

export interface SaleInput {
  items: { product_id: string; quantity: number; unit: SaleUnit }[];
  discount_type: DiscountType;
  osca_pwd_id?: string;
  customer_name?: string;
  payment_method: PaymentMethod;
  prescriber_name?: string;
  prescriber_license?: string;
  rx_reference?: string;
}

export interface ReceiveInput {
  product_id: string;
  lot_number: string;
  expiry_date: string;
  sealed_boxes: number;
  loose_pieces: number;
  cost_per_box: number | null;
}

export type NewProductInput = Omit<Product, "id" | "store_id">;

export interface ScPwdRow {
  sold_at: string;
  receipt_no: string;
  discount_type: DiscountType;
  customer_name: string | null;
  osca_pwd_id: string | null;
  items_summary: string | null;
  gross_amount: number;
  vat_exempt_deduction: number;
  sc_pwd_discount: number;
  net_payable: number;
  cashier_name: string | null;
}

export interface RxRow {
  sold_at: string;
  receipt_no: string;
  customer_name: string | null;
  prescriber_name: string | null;
  prescriber_license: string | null;
  rx_reference: string | null;
  generic_name: string;
  brand_name: string | null;
  dosage_form: string | null;
  quantity: number;
  unit: SaleUnit;
  pieces: number;
  lot_numbers: string | null;
  is_antibiotic: boolean;
  dispensed_by: string | null;
  dispenser_prc: string | null;
}
