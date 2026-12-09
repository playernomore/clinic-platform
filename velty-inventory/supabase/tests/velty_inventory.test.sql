-- VELTY Inventory SQL tests: FEFO deduction, box opening, discount math, RLS.
-- Run with supabase/tests/run-local.sh. Every check raises on failure.
\set ON_ERROR_STOP 1

-- ---------------------------------------------------------------- fixtures
INSERT INTO public.stores (id, slug, name) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'botika-a', 'Botika A'),
  ('00000000-0000-0000-0000-0000000000b1', 'botika-b', 'Botika B');
INSERT INTO public.store_members (store_id, user_id, role, full_name, prc_number) VALUES
  ('00000000-0000-0000-0000-0000000000a1', '11111111-0000-0000-0000-000000000001', 'owner', 'Owner A', NULL),
  ('00000000-0000-0000-0000-0000000000a1', '11111111-0000-0000-0000-000000000002', 'cashier', 'Cashier A', NULL),
  ('00000000-0000-0000-0000-0000000000a1', '11111111-0000-0000-0000-000000000004', 'pharmacist', 'RPh A', '0123456'),
  ('00000000-0000-0000-0000-0000000000b1', '11111111-0000-0000-0000-000000000003', 'owner', 'Owner B', NULL);
INSERT INTO public.products (id, store_id, sku, brand_name, generic_name, dosage_form, unit_name, tablets_per_box,
                             retail_price_per_piece, retail_price_per_box, is_vat_exempt_eligible, requires_rx, is_antibiotic) VALUES
  ('22222222-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', '4800001', 'Biogesic', 'Paracetamol 500mg', 'tablet', 'tablet', 10, 5.00, 45.00, TRUE, FALSE, FALSE),
  ('22222222-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', '4800002', 'Amoxil', 'Amoxicillin 500mg', 'capsule', 'capsule', 21, 12.00, 250.00, TRUE, TRUE, TRUE),
  ('22222222-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', '4800003', 'Shampoo', 'Shampoo 180ml', 'bottle', 'bottle', 1, 120.00, 120.00, FALSE, FALSE, FALSE);
INSERT INTO public.inventory_batches (id, store_id, product_id, lot_number, expiry_date, sealed_boxes, loose_pieces, created_at) VALUES
  ('33333333-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-0000000000a1', '22222222-0000-0000-0000-000000000001', 'EXPIRED', public.velty_today(),       2, 5, now() - interval '3 days'),
  ('33333333-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', '22222222-0000-0000-0000-000000000001', 'LOT-A',   public.velty_today() + 30,  1, 3, now() - interval '2 days'),
  ('33333333-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000a1', '22222222-0000-0000-0000-000000000001', 'LOT-B',   public.velty_today() + 200, 5, 0, now() - interval '1 day'),
  ('33333333-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', '22222222-0000-0000-0000-000000000002', 'AMX-1',   public.velty_today() + 90,  2, 0, now()),
  ('33333333-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', '22222222-0000-0000-0000-000000000003', 'SH-1',    public.velty_today() + 400, 10, 0, now());

-- ------------------------------------------------- act as Cashier A (RLS on)
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000002', false);

-- 1. FEFO piece sale: skips the expired lot, uses LOT-A loose (3), opens LOT-A's
--    box (10), then opens one LOT-B box for the last 2 pieces.
DO $$
DECLARE s public.pos_sales; a public.inventory_batches; b public.inventory_batches; e public.inventory_batches;
BEGIN
  s := public.complete_pos_sale('00000000-0000-0000-0000-0000000000a1',
        '[{"product_id":"22222222-0000-0000-0000-000000000001","quantity":15,"unit":"piece"}]');
  SELECT * INTO a FROM public.inventory_batches WHERE id = '33333333-0000-0000-0000-00000000000a';
  SELECT * INTO b FROM public.inventory_batches WHERE id = '33333333-0000-0000-0000-00000000000b';
  SELECT * INTO e FROM public.inventory_batches WHERE id = '33333333-0000-0000-0000-00000000000e';
  ASSERT a.sealed_boxes = 0 AND a.loose_pieces = 0, format('LOT-A should be empty: %s/%s', a.sealed_boxes, a.loose_pieces);
  ASSERT b.sealed_boxes = 4 AND b.loose_pieces = 8, format('LOT-B should be 4 boxes + 8 loose: %s/%s', b.sealed_boxes, b.loose_pieces);
  ASSERT e.sealed_boxes = 2 AND e.loose_pieces = 5, 'expired lot must not be touched';
  ASSERT s.receipt_no = 'OR-00000001', s.receipt_no;
  ASSERT s.gross_amount = 75.00 AND s.net_payable = 75.00 AND s.sc_pwd_discount = 0, 'no-discount totals';
  ASSERT s.cashier_id = '11111111-0000-0000-0000-000000000002', 'cashier recorded';
  ASSERT jsonb_array_length(s.items->0->'batches') = 2, 'two lots allocated';
  ASSERT s.items->0->'batches'->0->>'lot_number' = 'LOT-A', 'FEFO: LOT-A first';
END $$;

-- 2. Senior Citizen: 1 box Biogesic (45.00, VAT-exempt eligible) + 1 shampoo (120.00, not eligible).
--    VAT-exempt price = 45/1.12 = 40.18; VAT deduction = 4.82; 20% = 8.04; net = 165 - 4.82 - 8.04 = 152.14
DO $$
DECLARE s public.pos_sales; b public.inventory_batches;
BEGIN
  s := public.complete_pos_sale('00000000-0000-0000-0000-0000000000a1',
        '[{"product_id":"22222222-0000-0000-0000-000000000001","quantity":1,"unit":"box"},
          {"product_id":"22222222-0000-0000-0000-000000000003","quantity":1,"unit":"piece"}]',
        'senior_citizen', 'OSCA-12345', 'Lola Remedios', 'gcash');
  ASSERT s.gross_amount = 165.00, s.gross_amount::text;
  ASSERT s.vat_exempt_deduction = 4.82, s.vat_exempt_deduction::text;
  ASSERT s.sc_pwd_discount = 8.04, s.sc_pwd_discount::text;
  ASSERT s.net_payable = 152.14, s.net_payable::text;
  ASSERT s.receipt_no = 'OR-00000002', s.receipt_no;
  SELECT * INTO b FROM public.inventory_batches WHERE id = '33333333-0000-0000-0000-00000000000b';
  ASSERT b.sealed_boxes = 3 AND b.loose_pieces = 8, 'box sale takes a sealed box, leaves loose pieces';
END $$;

-- 3. Discount needs ID + name; insufficient stock rolls back everything.
DO $$ BEGIN
  PERFORM public.complete_pos_sale('00000000-0000-0000-0000-0000000000a1',
    '[{"product_id":"22222222-0000-0000-0000-000000000001","quantity":1,"unit":"piece"}]', 'pwd');
  RAISE EXCEPTION 'expected missing-ID error';
EXCEPTION WHEN invalid_parameter_value THEN NULL; END $$;

DO $$
DECLARE b public.inventory_batches;
BEGIN
  BEGIN
    PERFORM public.complete_pos_sale('00000000-0000-0000-0000-0000000000a1',
      '[{"product_id":"22222222-0000-0000-0000-000000000003","quantity":2,"unit":"piece"},
        {"product_id":"22222222-0000-0000-0000-000000000001","quantity":39,"unit":"piece"}]');
    RAISE EXCEPTION 'expected insufficient stock';
  EXCEPTION WHEN raise_exception THEN
    ASSERT SQLERRM LIKE 'Insufficient unexpired stock%', SQLERRM;
  END;
  SELECT * INTO b FROM public.inventory_batches WHERE id = '33333333-0000-0000-0000-0000000000d1';
  ASSERT b.sealed_boxes = 9, 'shampoo deduction must be rolled back';
  SELECT * INTO b FROM public.inventory_batches WHERE id = '33333333-0000-0000-0000-00000000000b';
  ASSERT b.sealed_boxes = 3 AND b.loose_pieces = 8, 'paracetamol untouched after failed sale';
  ASSERT (SELECT count(*) FROM public.pos_sales) = 2, 'no sale row from the failed sale';
END $$;

-- Exactly the remaining 38 unexpired pieces sells fine.
SELECT (public.complete_pos_sale('00000000-0000-0000-0000-0000000000a1',
  '[{"product_id":"22222222-0000-0000-0000-000000000001","quantity":38,"unit":"piece"}]')).id IS NOT NULL AS sold_all;
DO $$ BEGIN
  ASSERT (SELECT sealed_boxes + loose_pieces FROM public.inventory_batches WHERE id = '33333333-0000-0000-0000-00000000000b') = 0, 'LOT-B empty';
END $$;

-- 4. Rx items need the prescriber; with it, the sale is logged.
DO $$ BEGIN
  PERFORM public.complete_pos_sale('00000000-0000-0000-0000-0000000000a1',
    '[{"product_id":"22222222-0000-0000-0000-000000000002","quantity":21,"unit":"piece"}]');
  RAISE EXCEPTION 'expected prescriber error';
EXCEPTION WHEN invalid_parameter_value THEN NULL; END $$;
SELECT (public.complete_pos_sale('00000000-0000-0000-0000-0000000000a1',
  '[{"product_id":"22222222-0000-0000-0000-000000000002","quantity":7,"unit":"piece"}]',
  'none', NULL, 'Juan Dela Cruz', 'qr_ph', 'Dr. Santos', 'PRC 0099887', 'RX-01')).id IS NOT NULL AS rx_sold;

-- 5. open_inventory_box: +21 loose per box on AMX-1 (was 1 box + 14 loose after the sale above).
DO $$
DECLARE r public.inventory_batches;
BEGIN
  r := public.open_inventory_box('33333333-0000-0000-0000-0000000000c1');
  ASSERT r.sealed_boxes = 0 AND r.loose_pieces = 35, format('%s/%s', r.sealed_boxes, r.loose_pieces);
  BEGIN
    PERFORM public.open_inventory_box('33333333-0000-0000-0000-0000000000c1');
    RAISE EXCEPTION 'expected no sealed boxes';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE 'No sealed boxes%', SQLERRM; END;
END $$;

-- 6. Cashiers cannot write sales or stock directly, nor change the plan.
DO $$ BEGIN
  INSERT INTO public.pos_sales (store_id, receipt_no, items) VALUES ('00000000-0000-0000-0000-0000000000a1', 'X', '[]');
  RAISE EXCEPTION 'expected insert denied';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN
  UPDATE public.stores SET plan_tier = 'multibranch';
  RAISE EXCEPTION 'expected update denied';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$
DECLARE n INT;
BEGIN
  UPDATE public.inventory_batches SET loose_pieces = 999 WHERE id = '33333333-0000-0000-0000-0000000000d1';
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 0, 'cashier must not edit batches directly';
END $$;
DO $$ BEGIN
  PERFORM public.reserve_store_storage('00000000-0000-0000-0000-0000000000a1', 1);
  RAISE EXCEPTION 'expected storage RPC denied';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;

-- 7. Logbooks are locked on Starter.
DO $$ BEGIN
  PERFORM * FROM public.rx_logbook('00000000-0000-0000-0000-0000000000a1', public.velty_today());
  RAISE EXCEPTION 'expected logbook lock';
EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'LOGBOOK_LOCKED', SQLERRM; END $$;

-- 8. Search returns the FEFO lot and skips expired stock.
DO $$
DECLARE r RECORD;
BEGIN
  SELECT * INTO r FROM public.pos_product_search('00000000-0000-0000-0000-0000000000a1', '4800002');
  ASSERT r.fefo_lot_number = 'AMX-1' AND r.available_pieces = 35, format('%s %s', r.fefo_lot_number, r.available_pieces);
  SELECT * INTO r FROM public.pos_product_search('00000000-0000-0000-0000-0000000000a1', 'paracetamol');
  ASSERT r.fefo_lot_number IS NULL AND r.available_pieces = 0, 'only the expired lot has stock';
END $$;

-- ---------------------------------------------- act as Owner B (other store)
SELECT set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000003', false);
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.products) = 0, 'store B must not see store A products';
  ASSERT (SELECT count(*) FROM public.pos_sales) = 0, 'store B must not see store A sales';
  BEGIN
    PERFORM public.complete_pos_sale('00000000-0000-0000-0000-0000000000a1',
      '[{"product_id":"22222222-0000-0000-0000-000000000003","quantity":1,"unit":"piece"}]');
    RAISE EXCEPTION 'expected not a member';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.open_inventory_box('33333333-0000-0000-0000-0000000000d1');
    RAISE EXCEPTION 'expected not found';
  EXCEPTION WHEN no_data_found THEN NULL; END;
END $$;

-- ------------------------------------- unlock logbooks (VELTY staff), owner A reads
RESET ROLE;
UPDATE public.stores SET has_logbook_export = TRUE WHERE slug = 'botika-a';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-0000-0000-0000-000000000001', false);
DO $$
DECLARE r RECORD;
BEGIN
  ASSERT (SELECT count(*) FROM public.scpwd_logbook('00000000-0000-0000-0000-0000000000a1', public.velty_today())) = 1, 'one SC sale';
  SELECT * INTO r FROM public.rx_logbook('00000000-0000-0000-0000-0000000000a1', public.velty_today());
  ASSERT r.prescriber_name = 'Dr. Santos' AND r.is_antibiotic AND r.lot_numbers LIKE 'AMX-1%' AND r.dispensed_by = 'Cashier A', 'rx logbook row';
  UPDATE public.stores SET address = 'Rizal Ave, Manila' WHERE slug = 'botika-a';
END $$;
RESET ROLE;

-- service role can reserve storage up to the limit only.
SET ROLE service_role;
DO $$ BEGIN
  ASSERT public.reserve_store_storage('00000000-0000-0000-0000-0000000000a1', 1000), 'reserve ok';
  ASSERT NOT public.reserve_store_storage('00000000-0000-0000-0000-0000000000a1', 10737418240), 'over limit refused';
END $$;
RESET ROLE;
SELECT 'ok' AS velty_inventory_tests;
