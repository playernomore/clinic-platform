-- =============================================================================
-- VELTY Inventory: initial schema (Philippine pharmacy / drugstore / retail POS)
--
-- Idempotent: every statement can be re-run on a database that already has it
-- (CREATE ... IF NOT EXISTS, CREATE OR REPLACE, DROP POLICY / TRIGGER IF EXISTS).
--
-- Tenancy: one row in public.stores per pharmacy, served at [slug].veltysolutions.com.
-- Access: Row-Level Security scoped to ACTIVE rows in public.store_members.
-- Stock-changing writes from the counter go through SECURITY DEFINER RPCs that
-- check membership themselves (open_inventory_box, complete_pos_sale).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. stores
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  address TEXT,
  tin TEXT,
  fda_lto_number TEXT,
  plan_tier TEXT NOT NULL DEFAULT 'starter',
  max_counters INTEGER NOT NULL DEFAULT 1,
  max_branches INTEGER NOT NULL DEFAULT 1,
  storage_used_bytes BIGINT NOT NULL DEFAULT 0,
  storage_limit_bytes BIGINT NOT NULL DEFAULT 10737418240, -- 10 GB
  has_logbook_export BOOLEAN NOT NULL DEFAULT FALSE,
  has_google_drive BOOLEAN NOT NULL DEFAULT FALSE,
  assigned_rep_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Running official receipt counter (issued inside complete_pos_sale).
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS receipt_seq BIGINT NOT NULL DEFAULT 0;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stores_plan_tier_check') THEN
    ALTER TABLE public.stores ADD CONSTRAINT stores_plan_tier_check
      CHECK (plan_tier IN ('starter', 'growth', 'multibranch'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stores_slug_format_check') THEN
    ALTER TABLE public.stores ADD CONSTRAINT stores_slug_format_check
      CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stores_storage_check') THEN
    ALTER TABLE public.stores ADD CONSTRAINT stores_storage_check
      CHECK (storage_used_bytes >= 0 AND storage_limit_bytes >= 0);
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. store_members
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.store_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  role TEXT NOT NULL DEFAULT 'cashier' CHECK (role IN ('owner', 'pharmacist', 'cashier')),
  full_name TEXT,
  prc_number TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (store_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_store_members_user ON public.store_members(user_id) WHERE is_active;

-- -----------------------------------------------------------------------------
-- 3. products
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  barcode TEXT,
  brand_name TEXT,
  generic_name TEXT NOT NULL,
  dosage_form TEXT,
  unit_name TEXT NOT NULL DEFAULT 'tablet',
  tablets_per_box INT NOT NULL DEFAULT 1 CHECK (tablets_per_box >= 1),
  retail_price_per_piece NUMERIC(10,2) CHECK (retail_price_per_piece >= 0),
  retail_price_per_box NUMERIC(10,2) CHECK (retail_price_per_box >= 0),
  is_vat_exempt_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  requires_rx BOOLEAN NOT NULL DEFAULT FALSE,
  is_antibiotic BOOLEAN NOT NULL DEFAULT FALSE,
  reorder_level_pieces INT NOT NULL DEFAULT 50,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (store_id, sku)
);
CREATE INDEX IF NOT EXISTS idx_products_store_barcode ON public.products(store_id, barcode);
CREATE INDEX IF NOT EXISTS idx_products_store_generic ON public.products(store_id, lower(generic_name));
CREATE INDEX IF NOT EXISTS idx_products_store_brand ON public.products(store_id, lower(brand_name));

-- -----------------------------------------------------------------------------
-- 4. inventory_batches (one row per received lot)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  lot_number TEXT NOT NULL,
  expiry_date DATE NOT NULL,
  sealed_boxes INT NOT NULL DEFAULT 0 CHECK (sealed_boxes >= 0),
  loose_pieces INT NOT NULL DEFAULT 0 CHECK (loose_pieces >= 0),
  cost_per_box NUMERIC(10,2) CHECK (cost_per_box >= 0),
  supplier_invoice_r2_key TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
-- FEFO scan order: product, expiry, then receiving order.
CREATE INDEX IF NOT EXISTS idx_batches_fefo
  ON public.inventory_batches(store_id, product_id, expiry_date, created_at, id);
CREATE INDEX IF NOT EXISTS idx_batches_store_expiry ON public.inventory_batches(store_id, expiry_date);

-- A batch must belong to a product of the same store.
CREATE OR REPLACE FUNCTION public.velty_check_batch_store()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = NEW.product_id AND p.store_id = NEW.store_id) THEN
    RAISE EXCEPTION 'Product % does not belong to store %', NEW.product_id, NEW.store_id;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_batches_store_match ON public.inventory_batches;
CREATE TRIGGER trg_batches_store_match
  BEFORE INSERT OR UPDATE OF store_id, product_id ON public.inventory_batches
  FOR EACH ROW EXECUTE FUNCTION public.velty_check_batch_store();

-- -----------------------------------------------------------------------------
-- 5. pos_sales
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pos_sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  receipt_no TEXT NOT NULL,
  cashier_id UUID,
  items JSONB NOT NULL,
  gross_amount NUMERIC(10,2),
  vat_exempt_deduction NUMERIC(10,2),
  sc_pwd_discount NUMERIC(10,2),
  net_payable NUMERIC(10,2),
  discount_type TEXT DEFAULT 'none' CHECK (discount_type IN ('none', 'senior_citizen', 'pwd')),
  osca_pwd_id TEXT,
  customer_name TEXT,
  payment_method TEXT DEFAULT 'cash' CHECK (payment_method IN ('cash', 'qr_ph', 'gcash', 'maya')),
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (store_id, receipt_no)
);
-- Prescription logbook fields (required by complete_pos_sale when an Rx item is sold).
ALTER TABLE public.pos_sales ADD COLUMN IF NOT EXISTS prescriber_name TEXT;
ALTER TABLE public.pos_sales ADD COLUMN IF NOT EXISTS prescriber_license TEXT;
ALTER TABLE public.pos_sales ADD COLUMN IF NOT EXISTS rx_reference TEXT;
CREATE INDEX IF NOT EXISTS idx_pos_sales_store_created ON public.pos_sales(store_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 6. upgrade_requests (QR Ph upgrade modal)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.upgrade_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL DEFAULT auth.uid(),
  requested_tier TEXT NOT NULL CHECK (requested_tier IN ('growth', 'multibranch', 'logbook_addon')),
  payment_reference TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =============================================================================
-- Helper functions (SECURITY DEFINER with a pinned search_path)
-- =============================================================================

-- Business day in the Philippines. Supabase runs in UTC, so CURRENT_DATE would
-- roll over at 8:00 AM Manila time; FEFO and expiry checks use this instead.
CREATE OR REPLACE FUNCTION public.velty_today()
RETURNS DATE LANGUAGE sql STABLE
AS $$ SELECT (now() AT TIME ZONE 'Asia/Manila')::date $$;

CREATE OR REPLACE FUNCTION public.is_store_member(target_store_id UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.store_members
    WHERE store_id = target_store_id AND user_id = auth.uid() AND is_active
  );
$$;

CREATE OR REPLACE FUNCTION public.has_store_role(target_store_id UUID, roles TEXT[])
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.store_members
    WHERE store_id = target_store_id AND user_id = auth.uid() AND is_active AND role = ANY(roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.store_logbook_entitled(target_store_id UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.stores
    WHERE id = target_store_id
      AND (has_logbook_export OR plan_tier IN ('growth', 'multibranch'))
  );
$$;

-- Public lookup used by the [slug].veltysolutions.com router before sign-in.
CREATE OR REPLACE FUNCTION public.get_public_store(p_slug TEXT)
RETURNS TABLE (id UUID, slug TEXT, name TEXT)
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$ SELECT s.id, s.slug, s.name FROM public.stores s WHERE s.slug = lower(p_slug) $$;

-- =============================================================================
-- Row-Level Security
-- =============================================================================
ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.upgrade_requests ENABLE ROW LEVEL SECURITY;

-- stores: members read; owners may edit only the profile columns (plan, limits
-- and storage counters are changed by VELTY staff with the service role).
DROP POLICY IF EXISTS stores_select ON public.stores;
CREATE POLICY stores_select ON public.stores FOR SELECT TO authenticated
  USING (public.is_store_member(id));
DROP POLICY IF EXISTS stores_update_owner ON public.stores;
CREATE POLICY stores_update_owner ON public.stores FOR UPDATE TO authenticated
  USING (public.has_store_role(id, ARRAY['owner'])) WITH CHECK (public.has_store_role(id, ARRAY['owner']));
REVOKE INSERT, UPDATE, DELETE ON public.stores FROM anon, authenticated;
GRANT SELECT ON public.stores TO authenticated;
GRANT UPDATE (name, address, tin, fda_lto_number) ON public.stores TO authenticated;

-- store_members: members see their colleagues; owners manage the roster.
DROP POLICY IF EXISTS store_members_select ON public.store_members;
CREATE POLICY store_members_select ON public.store_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_store_member(store_id));
DROP POLICY IF EXISTS store_members_owner_insert ON public.store_members;
CREATE POLICY store_members_owner_insert ON public.store_members FOR INSERT TO authenticated
  WITH CHECK (public.has_store_role(store_id, ARRAY['owner']));
DROP POLICY IF EXISTS store_members_owner_update ON public.store_members;
CREATE POLICY store_members_owner_update ON public.store_members FOR UPDATE TO authenticated
  USING (public.has_store_role(store_id, ARRAY['owner']))
  WITH CHECK (public.has_store_role(store_id, ARRAY['owner']));
DROP POLICY IF EXISTS store_members_owner_delete ON public.store_members;
CREATE POLICY store_members_owner_delete ON public.store_members FOR DELETE TO authenticated
  USING (public.has_store_role(store_id, ARRAY['owner']) AND user_id <> auth.uid());

-- products: all members read; owner/pharmacist maintain; owner deletes.
DROP POLICY IF EXISTS products_select ON public.products;
CREATE POLICY products_select ON public.products FOR SELECT TO authenticated
  USING (public.is_store_member(store_id));
DROP POLICY IF EXISTS products_insert ON public.products;
CREATE POLICY products_insert ON public.products FOR INSERT TO authenticated
  WITH CHECK (public.has_store_role(store_id, ARRAY['owner', 'pharmacist']));
DROP POLICY IF EXISTS products_update ON public.products;
CREATE POLICY products_update ON public.products FOR UPDATE TO authenticated
  USING (public.has_store_role(store_id, ARRAY['owner', 'pharmacist']))
  WITH CHECK (public.has_store_role(store_id, ARRAY['owner', 'pharmacist']));
DROP POLICY IF EXISTS products_delete ON public.products;
CREATE POLICY products_delete ON public.products FOR DELETE TO authenticated
  USING (public.has_store_role(store_id, ARRAY['owner']));

-- inventory_batches: all members read; owner/pharmacist receive and adjust.
DROP POLICY IF EXISTS batches_select ON public.inventory_batches;
CREATE POLICY batches_select ON public.inventory_batches FOR SELECT TO authenticated
  USING (public.is_store_member(store_id));
DROP POLICY IF EXISTS batches_insert ON public.inventory_batches;
CREATE POLICY batches_insert ON public.inventory_batches FOR INSERT TO authenticated
  WITH CHECK (public.has_store_role(store_id, ARRAY['owner', 'pharmacist']));
DROP POLICY IF EXISTS batches_update ON public.inventory_batches;
CREATE POLICY batches_update ON public.inventory_batches FOR UPDATE TO authenticated
  USING (public.has_store_role(store_id, ARRAY['owner', 'pharmacist']))
  WITH CHECK (public.has_store_role(store_id, ARRAY['owner', 'pharmacist']));
DROP POLICY IF EXISTS batches_delete ON public.inventory_batches;
CREATE POLICY batches_delete ON public.inventory_batches FOR DELETE TO authenticated
  USING (public.has_store_role(store_id, ARRAY['owner']));

-- pos_sales: members read. No direct writes: sales are created only by
-- complete_pos_sale so stock and the receipt are always deducted together.
DROP POLICY IF EXISTS pos_sales_select ON public.pos_sales;
CREATE POLICY pos_sales_select ON public.pos_sales FOR SELECT TO authenticated
  USING (public.is_store_member(store_id));
REVOKE INSERT, UPDATE, DELETE ON public.pos_sales FROM anon, authenticated;
GRANT SELECT ON public.pos_sales TO authenticated;

-- upgrade_requests: owners file and see their own store's requests.
DROP POLICY IF EXISTS upgrade_requests_select ON public.upgrade_requests;
CREATE POLICY upgrade_requests_select ON public.upgrade_requests FOR SELECT TO authenticated
  USING (public.has_store_role(store_id, ARRAY['owner']));
DROP POLICY IF EXISTS upgrade_requests_insert ON public.upgrade_requests;
CREATE POLICY upgrade_requests_insert ON public.upgrade_requests FOR INSERT TO authenticated
  WITH CHECK (public.has_store_role(store_id, ARRAY['owner']) AND requested_by = auth.uid() AND status = 'pending');

-- =============================================================================
-- RPC: open_inventory_box — breaks one sealed box into loose pieces.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.open_inventory_box(p_batch_id UUID)
RETURNS public.inventory_batches
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch public.inventory_batches;
  v_per_box INT;
BEGIN
  SELECT * INTO v_batch FROM public.inventory_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_store_member(v_batch.store_id) THEN
    RAISE EXCEPTION 'Batch not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_batch.sealed_boxes <= 0 THEN
    RAISE EXCEPTION 'No sealed boxes left in lot %', v_batch.lot_number USING ERRCODE = 'P0001';
  END IF;

  SELECT tablets_per_box INTO v_per_box FROM public.products WHERE id = v_batch.product_id;

  UPDATE public.inventory_batches
     SET sealed_boxes = sealed_boxes - 1,
         loose_pieces = loose_pieces + v_per_box
   WHERE id = p_batch_id
  RETURNING * INTO v_batch;

  RETURN v_batch;
END;
$$;

-- =============================================================================
-- RPC: complete_pos_sale — FEFO stock deduction + sale record, all or nothing.
--
-- p_items: [{ "product_id": uuid, "quantity": int > 0, "unit": "piece" | "box" }]
--
-- * Prices come from public.products, never from the client.
-- * Batches that are expired (expiry_date <= Manila today) are never touched.
-- * Every batch the sale could touch is locked FOR UPDATE up front, in
--   (product_id, id) order, so two counters cannot deadlock or oversell.
-- * Piece sales walk batches by earliest expiry; within a batch, loose pieces
--   are used first and sealed boxes are opened only for the remainder (the
--   unused pieces of an opened box stay in loose_pieces).
-- * Box sales take sealed boxes only, earliest expiry first.
-- * Any shortfall raises, rolling back every deduction made so far.
--
-- Senior Citizen / PWD (RA 9994 / RA 10754), for is_vat_exempt_eligible lines:
--   VAT-exempt price     = eligible gross / 1.12
--   VAT deduction        = eligible gross - VAT-exempt price
--   20% SC/PWD discount  = VAT-exempt price * 0.20
--   Net payable          = gross - VAT deduction - SC/PWD discount
-- =============================================================================
CREATE OR REPLACE FUNCTION public.complete_pos_sale(
  p_store_id UUID,
  p_items JSONB,
  p_discount_type TEXT DEFAULT 'none',
  p_osca_pwd_id TEXT DEFAULT NULL,
  p_customer_name TEXT DEFAULT NULL,
  p_payment_method TEXT DEFAULT 'cash',
  p_prescriber_name TEXT DEFAULT NULL,
  p_prescriber_license TEXT DEFAULT NULL,
  p_rx_reference TEXT DEFAULT NULL
)
RETURNS public.pos_sales
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := public.velty_today();
  v_discount TEXT := coalesce(nullif(trim(p_discount_type), ''), 'none');
  v_payment TEXT := coalesce(nullif(trim(p_payment_method), ''), 'cash');
  v_line JSONB;
  v_product public.products;
  v_batch public.inventory_batches;
  v_unit TEXT;
  v_qty INT;
  v_remaining INT;
  v_take_loose INT;
  v_open INT;
  v_take_open INT;
  v_take_boxes INT;
  v_unit_price NUMERIC(10,2);
  v_line_total NUMERIC(12,2);
  v_allocations JSONB;
  v_items JSONB := '[]'::jsonb;
  v_gross NUMERIC(12,2) := 0;
  v_eligible_gross NUMERIC(12,2) := 0;
  v_vat_exempt_price NUMERIC(12,2) := 0;
  v_vat_deduction NUMERIC(12,2) := 0;
  v_sc_pwd NUMERIC(12,2) := 0;
  v_has_rx BOOLEAN := FALSE;
  v_seq BIGINT;
  v_sale public.pos_sales;
BEGIN
  IF NOT public.is_store_member(p_store_id) THEN
    RAISE EXCEPTION 'Not a member of this store' USING ERRCODE = '42501';
  END IF;
  IF v_discount NOT IN ('none', 'senior_citizen', 'pwd') THEN
    RAISE EXCEPTION 'Unknown discount type %', v_discount USING ERRCODE = '22023';
  END IF;
  IF v_payment NOT IN ('cash', 'qr_ph', 'gcash', 'maya') THEN
    RAISE EXCEPTION 'Unknown payment method %', v_payment USING ERRCODE = '22023';
  END IF;
  IF v_discount <> 'none' AND (nullif(trim(p_osca_pwd_id), '') IS NULL OR nullif(trim(p_customer_name), '') IS NULL) THEN
    RAISE EXCEPTION 'Senior Citizen / PWD discount needs the OSCA/PWD ID number and customer name'
      USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'The cart is empty' USING ERRCODE = '22023';
  END IF;

  -- Lock every non-expired batch of every product in the cart, in a fixed order.
  PERFORM 1
    FROM public.inventory_batches b
   WHERE b.store_id = p_store_id
     AND b.expiry_date > v_today
     AND b.product_id IN (
       SELECT (e->>'product_id')::uuid FROM jsonb_array_elements(p_items) e
     )
   ORDER BY b.product_id, b.id
   FOR UPDATE;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_unit := coalesce(v_line->>'unit', 'piece');
    v_qty := (v_line->>'quantity')::int;
    IF v_unit NOT IN ('piece', 'box') THEN
      RAISE EXCEPTION 'Unknown unit %', v_unit USING ERRCODE = '22023';
    END IF;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Quantity must be a whole number above zero' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_product FROM public.products
     WHERE id = (v_line->>'product_id')::uuid AND store_id = p_store_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product % is not in this store', v_line->>'product_id' USING ERRCODE = 'P0002';
    END IF;

    v_unit_price := CASE v_unit WHEN 'box' THEN v_product.retail_price_per_box ELSE v_product.retail_price_per_piece END;
    IF v_unit_price IS NULL THEN
      RAISE EXCEPTION 'No % price set for %', v_unit, coalesce(v_product.brand_name, v_product.generic_name)
        USING ERRCODE = '22023';
    END IF;

    v_remaining := v_qty;
    v_allocations := '[]'::jsonb;

    FOR v_batch IN
      SELECT * FROM public.inventory_batches b
       WHERE b.store_id = p_store_id
         AND b.product_id = v_product.id
         AND b.expiry_date > v_today
         AND (b.loose_pieces > 0 OR b.sealed_boxes > 0)
       ORDER BY b.expiry_date, b.created_at, b.id
    LOOP
      EXIT WHEN v_remaining = 0;

      IF v_unit = 'box' THEN
        v_take_boxes := least(v_batch.sealed_boxes, v_remaining);
        CONTINUE WHEN v_take_boxes = 0;
        UPDATE public.inventory_batches SET sealed_boxes = sealed_boxes - v_take_boxes WHERE id = v_batch.id;
        v_remaining := v_remaining - v_take_boxes;
        v_allocations := v_allocations || jsonb_build_object(
          'batch_id', v_batch.id, 'lot_number', v_batch.lot_number, 'expiry_date', v_batch.expiry_date,
          'boxes', v_take_boxes, 'pieces', v_take_boxes * v_product.tablets_per_box, 'boxes_opened', 0);
      ELSE
        -- 1) loose pieces of this batch first
        v_take_loose := least(v_batch.loose_pieces, v_remaining);
        v_remaining := v_remaining - v_take_loose;
        -- 2) open just enough sealed boxes of this batch for the rest
        v_open := least(v_batch.sealed_boxes, ceil(v_remaining::numeric / v_product.tablets_per_box)::int);
        v_take_open := least(v_open * v_product.tablets_per_box, v_remaining);
        v_remaining := v_remaining - v_take_open;

        CONTINUE WHEN v_take_loose + v_take_open = 0;
        UPDATE public.inventory_batches
           SET sealed_boxes = sealed_boxes - v_open,
               loose_pieces = loose_pieces - v_take_loose + (v_open * v_product.tablets_per_box) - v_take_open
         WHERE id = v_batch.id;
        v_allocations := v_allocations || jsonb_build_object(
          'batch_id', v_batch.id, 'lot_number', v_batch.lot_number, 'expiry_date', v_batch.expiry_date,
          'boxes', 0, 'pieces', v_take_loose + v_take_open, 'boxes_opened', v_open);
      END IF;
    END LOOP;

    IF v_remaining > 0 THEN
      RAISE EXCEPTION 'Insufficient unexpired stock for % (% %(s) requested, % short)',
        coalesce(v_product.brand_name, v_product.generic_name), v_qty,
        CASE v_unit WHEN 'box' THEN 'sealed box' ELSE v_product.unit_name END, v_remaining
        USING ERRCODE = 'P0001', HINT = 'insufficient_stock';
    END IF;

    v_line_total := round(v_qty * v_unit_price, 2);
    v_gross := v_gross + v_line_total;
    IF v_discount <> 'none' AND v_product.is_vat_exempt_eligible THEN
      v_eligible_gross := v_eligible_gross + v_line_total;
    END IF;
    v_has_rx := v_has_rx OR v_product.requires_rx OR v_product.is_antibiotic;

    v_items := v_items || jsonb_build_object(
      'product_id', v_product.id,
      'sku', v_product.sku,
      'brand_name', v_product.brand_name,
      'generic_name', v_product.generic_name,
      'dosage_form', v_product.dosage_form,
      'unit', v_unit,
      'unit_name', v_product.unit_name,
      'quantity', v_qty,
      'pieces', CASE v_unit WHEN 'box' THEN v_qty * v_product.tablets_per_box ELSE v_qty END,
      'unit_price', v_unit_price,
      'line_total', v_line_total,
      'is_vat_exempt_eligible', v_product.is_vat_exempt_eligible,
      'requires_rx', v_product.requires_rx,
      'is_antibiotic', v_product.is_antibiotic,
      'batches', v_allocations
    );
  END LOOP;

  IF v_has_rx AND nullif(trim(p_prescriber_name), '') IS NULL THEN
    RAISE EXCEPTION 'Prescription items need the prescribing doctor''s name for the Rx logbook'
      USING ERRCODE = '22023';
  END IF;

  IF v_eligible_gross > 0 THEN
    v_vat_exempt_price := round(v_eligible_gross / 1.12, 2);
    v_vat_deduction := v_eligible_gross - v_vat_exempt_price;
    v_sc_pwd := round(v_vat_exempt_price * 0.20, 2);
  END IF;

  UPDATE public.stores SET receipt_seq = receipt_seq + 1 WHERE id = p_store_id RETURNING receipt_seq INTO v_seq;

  INSERT INTO public.pos_sales (
    store_id, receipt_no, cashier_id, items,
    gross_amount, vat_exempt_deduction, sc_pwd_discount, net_payable,
    discount_type, osca_pwd_id, customer_name, payment_method,
    prescriber_name, prescriber_license, rx_reference
  ) VALUES (
    p_store_id, 'OR-' || to_char(v_seq, 'FM00000000'), auth.uid(), v_items,
    v_gross, v_vat_deduction, v_sc_pwd, v_gross - v_vat_deduction - v_sc_pwd,
    v_discount, nullif(trim(p_osca_pwd_id), ''), nullif(trim(p_customer_name), ''), v_payment,
    nullif(trim(p_prescriber_name), ''), nullif(trim(p_prescriber_license), ''), nullif(trim(p_rx_reference), '')
  )
  RETURNING * INTO v_sale;

  RETURN v_sale;
END;
$$;

-- =============================================================================
-- RPC: pos_product_search — counter search with the FEFO lot to sell next.
-- SECURITY INVOKER: RLS limits it to the caller's stores.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.pos_product_search(p_store_id UUID, p_query TEXT, p_limit INT DEFAULT 20)
RETURNS TABLE (
  product_id UUID, sku TEXT, barcode TEXT, brand_name TEXT, generic_name TEXT, dosage_form TEXT,
  unit_name TEXT, tablets_per_box INT, retail_price_per_piece NUMERIC, retail_price_per_box NUMERIC,
  is_vat_exempt_eligible BOOLEAN, requires_rx BOOLEAN, is_antibiotic BOOLEAN,
  fefo_batch_id UUID, fefo_lot_number TEXT, fefo_expiry_date DATE, fefo_loose_pieces INT, fefo_sealed_boxes INT,
  available_pieces BIGINT, available_boxes BIGINT
)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public
AS $$
  WITH q AS (SELECT lower(trim(coalesce(p_query, ''))) AS t)
  SELECT p.id, p.sku, p.barcode, p.brand_name, p.generic_name, p.dosage_form,
         p.unit_name, p.tablets_per_box, p.retail_price_per_piece, p.retail_price_per_box,
         p.is_vat_exempt_eligible, p.requires_rx, p.is_antibiotic,
         f.id, f.lot_number, f.expiry_date, f.loose_pieces, f.sealed_boxes,
         coalesce(s.pieces, 0), coalesce(s.boxes, 0)
    FROM q
    CROSS JOIN public.products p
    LEFT JOIN LATERAL (
      SELECT b.id, b.lot_number, b.expiry_date, b.loose_pieces, b.sealed_boxes
        FROM public.inventory_batches b
       WHERE b.product_id = p.id AND b.expiry_date > public.velty_today()
         AND (b.loose_pieces > 0 OR b.sealed_boxes > 0)
       ORDER BY b.expiry_date, b.created_at, b.id
       LIMIT 1
    ) f ON TRUE
    LEFT JOIN LATERAL (
      SELECT sum(b.loose_pieces + b.sealed_boxes * p.tablets_per_box) AS pieces, sum(b.sealed_boxes) AS boxes
        FROM public.inventory_batches b
       WHERE b.product_id = p.id AND b.expiry_date > public.velty_today()
    ) s ON TRUE
   WHERE p.store_id = p_store_id
     AND (q.t = ''
          OR lower(p.sku) = q.t OR lower(coalesce(p.barcode, '')) = q.t
          OR lower(p.generic_name) LIKE '%' || q.t || '%'
          OR lower(coalesce(p.brand_name, '')) LIKE '%' || q.t || '%')
   ORDER BY (lower(p.sku) = q.t OR lower(coalesce(p.barcode, '')) = q.t) DESC, p.generic_name, p.brand_name
   LIMIT least(greatest(coalesce(p_limit, 20), 1), 100);
$$;

-- =============================================================================
-- Logbooks (gated: has_logbook_export OR Growth / Multi-Branch tiers)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.scpwd_logbook(p_store_id UUID, p_month DATE)
RETURNS TABLE (
  sold_at TIMESTAMPTZ, receipt_no TEXT, discount_type TEXT, customer_name TEXT, osca_pwd_id TEXT,
  items_summary TEXT, gross_amount NUMERIC, vat_exempt_deduction NUMERIC, sc_pwd_discount NUMERIC,
  net_payable NUMERIC, cashier_name TEXT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from TIMESTAMPTZ := date_trunc('month', p_month)::timestamp AT TIME ZONE 'Asia/Manila';
  v_to TIMESTAMPTZ := (date_trunc('month', p_month) + interval '1 month')::timestamp AT TIME ZONE 'Asia/Manila';
BEGIN
  IF NOT public.is_store_member(p_store_id) THEN
    RAISE EXCEPTION 'Not a member of this store' USING ERRCODE = '42501';
  END IF;
  IF NOT public.store_logbook_entitled(p_store_id) THEN
    RAISE EXCEPTION 'LOGBOOK_LOCKED' USING ERRCODE = 'P0001', HINT = 'upgrade_required';
  END IF;
  RETURN QUERY
    SELECT s.created_at, s.receipt_no, s.discount_type, s.customer_name, s.osca_pwd_id,
           (SELECT string_agg(format('%s x%s %s', coalesce(i->>'brand_name', i->>'generic_name'), i->>'quantity', i->>'unit'), '; ')
              FROM jsonb_array_elements(s.items) i),
           s.gross_amount, s.vat_exempt_deduction, s.sc_pwd_discount, s.net_payable,
           m.full_name
      FROM public.pos_sales s
      LEFT JOIN public.store_members m ON m.store_id = s.store_id AND m.user_id = s.cashier_id
     WHERE s.store_id = p_store_id AND s.discount_type IN ('senior_citizen', 'pwd')
       AND s.created_at >= v_from AND s.created_at < v_to
     ORDER BY s.created_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.rx_logbook(p_store_id UUID, p_month DATE)
RETURNS TABLE (
  sold_at TIMESTAMPTZ, receipt_no TEXT, customer_name TEXT, prescriber_name TEXT, prescriber_license TEXT,
  rx_reference TEXT, generic_name TEXT, brand_name TEXT, dosage_form TEXT, quantity INT, unit TEXT,
  pieces INT, lot_numbers TEXT, is_antibiotic BOOLEAN, dispensed_by TEXT, dispenser_prc TEXT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from TIMESTAMPTZ := date_trunc('month', p_month)::timestamp AT TIME ZONE 'Asia/Manila';
  v_to TIMESTAMPTZ := (date_trunc('month', p_month) + interval '1 month')::timestamp AT TIME ZONE 'Asia/Manila';
BEGIN
  IF NOT public.is_store_member(p_store_id) THEN
    RAISE EXCEPTION 'Not a member of this store' USING ERRCODE = '42501';
  END IF;
  IF NOT public.store_logbook_entitled(p_store_id) THEN
    RAISE EXCEPTION 'LOGBOOK_LOCKED' USING ERRCODE = 'P0001', HINT = 'upgrade_required';
  END IF;
  RETURN QUERY
    SELECT s.created_at, s.receipt_no, s.customer_name, s.prescriber_name, s.prescriber_license, s.rx_reference,
           i->>'generic_name', i->>'brand_name', i->>'dosage_form', (i->>'quantity')::int, i->>'unit',
           (i->>'pieces')::int,
           (SELECT string_agg(format('%s (exp %s)', b->>'lot_number', b->>'expiry_date'), ', ')
              FROM jsonb_array_elements(i->'batches') b),
           coalesce((i->>'is_antibiotic')::boolean, FALSE),
           m.full_name, m.prc_number
      FROM public.pos_sales s
      CROSS JOIN LATERAL jsonb_array_elements(s.items) i
      LEFT JOIN public.store_members m ON m.store_id = s.store_id AND m.user_id = s.cashier_id
     WHERE s.store_id = p_store_id
       AND (coalesce((i->>'requires_rx')::boolean, FALSE) OR coalesce((i->>'is_antibiotic')::boolean, FALSE))
       AND s.created_at >= v_from AND s.created_at < v_to
     ORDER BY s.created_at;
END;
$$;

-- =============================================================================
-- Storage quota for Cloudflare R2 uploads (VELTY_BUCKET).
-- Called by the Pages Function with the service role after it has checked the
-- user's membership; reserves bytes atomically and refuses past the limit.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.reserve_store_storage(p_store_id UUID, p_bytes BIGINT)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_bytes IS NULL OR p_bytes <= 0 THEN
    RAISE EXCEPTION 'Upload size must be positive' USING ERRCODE = '22023';
  END IF;
  UPDATE public.stores
     SET storage_used_bytes = storage_used_bytes + p_bytes
   WHERE id = p_store_id AND storage_used_bytes + p_bytes <= storage_limit_bytes;
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_store_storage(p_store_id UUID, p_bytes BIGINT)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.stores
     SET storage_used_bytes = greatest(storage_used_bytes - greatest(p_bytes, 0), 0)
   WHERE id = p_store_id;
$$;

-- =============================================================================
-- Grants
-- =============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_members, public.products, public.inventory_batches TO authenticated;
GRANT SELECT, INSERT ON public.upgrade_requests TO authenticated;

REVOKE ALL ON FUNCTION public.open_inventory_box(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_inventory_box(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.complete_pos_sale(UUID, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_pos_sale(UUID, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.pos_product_search(UUID, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_product_search(UUID, TEXT, INT) TO authenticated;
REVOKE ALL ON FUNCTION public.scpwd_logbook(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.scpwd_logbook(UUID, DATE) TO authenticated;
REVOKE ALL ON FUNCTION public.rx_logbook(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rx_logbook(UUID, DATE) TO authenticated;
REVOKE ALL ON FUNCTION public.store_logbook_entitled(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.store_logbook_entitled(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.get_public_store(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_store(TEXT) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_store_storage(UUID, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_store_storage(UUID, BIGINT) TO service_role;
REVOKE ALL ON FUNCTION public.release_store_storage(UUID, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_store_storage(UUID, BIGINT) TO service_role;
