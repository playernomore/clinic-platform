-- 018 SQL tests: dispensary stock, FEFO checkout, Senior/PWD math.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE expected THEN RAISE EXCEPTION 'expected % got %', expected, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', expected, sql;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;
\set B '''b0000000-0000-4000-8000-00000000000b'''
\set SEC '''b1000000-0000-4000-8000-0000000000c1'''

\echo ===== add-on gate
UPDATE clinics SET has_dispensary = FALSE, billing_vat_registered = TRUE WHERE id = :B;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :SEC, false);
SELECT pg_temp.expect_error($$SELECT dispensary_receive_stock('b0000000-0000-4000-8000-00000000000b', 'Paracetamol 500mg', NULL, 'L1', (CURRENT_DATE + 300), 2, 10, 2.50)$$, 'addon_required');
RESET ROLE;
UPDATE clinics SET has_dispensary = TRUE WHERE id = :B;

\echo ===== receive stock, validation, direct writes blocked
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :SEC, false);
SELECT pg_temp.expect_error($$SELECT dispensary_receive_stock('b0000000-0000-4000-8000-00000000000b', 'Paracetamol 500mg', NULL, 'L0', CURRENT_DATE, 2, 10, 2.50)$$, 'invalid_expiry');
SELECT pg_temp.expect_error($$INSERT INTO dispensary_batches (clinic_id, medicine_name, expiry_date) VALUES ('b0000000-0000-4000-8000-00000000000b', 'X', CURRENT_DATE + 9)$$, '%row-level security%');
-- Later expiry first in insert order, so FEFO has to reorder.
SELECT id AS late FROM dispensary_receive_stock(:B, 'Paracetamol 500mg', 'Paracetamol', 'LATE', (CURRENT_DATE + 400), 2, 10, 3.00) \gset
SELECT id AS early FROM dispensary_receive_stock(:B, 'Paracetamol 500mg', 'Paracetamol', 'EARLY', (CURRENT_DATE + 30), 1, 10, 2.00) \gset
SELECT id AS rx FROM dispensary_receive_stock(:B, 'Vitamin C 500mg', NULL, 'V1', (CURRENT_DATE + 200), 1, 100, 1.00, FALSE) \gset

\echo ===== open box
SELECT pg_temp.check(boxes_in_stock = 0 AND loose_tablets = 10, 'open box') FROM dispensary_open_box(:'early');
SELECT pg_temp.expect_error($$SELECT dispensary_open_box('$$ || :'early' || $$')$$, 'no_boxes');

\echo ===== FEFO checkout with Senior discount (VAT-registered clinic)
-- 15 paracetamol: 10 loose EARLY at 2.00 (=20.00) + 5 from LATE (opens a box) at 3.00 (=15.00) => 35.00 eligible
-- 10 vitamin C at 1.00, not eligible => 10.00
-- eligible: base = round(35/1.12) = 31.25, vat_exempt 3.75, discount 6.25, due 25.00; total 35.00
SELECT pg_temp.expect_error($$SELECT dispense_sale('b0000000-0000-4000-8000-00000000000b', '[{"medicine_name":"Paracetamol 500mg","quantity":15}]', 'senior_citizen')$$, 'discount_id_required');
SELECT * FROM dispense_sale(:B, '[{"medicine_name":"paracetamol 500mg","quantity":15},{"medicine_name":"Vitamin C 500mg","quantity":10}]',
  'senior_citizen', 'SC-123', 'b2000000-0000-4000-8000-000000000003') \gset s_
SELECT pg_temp.check(:'s_subtotal'::numeric = 45.00, 'subtotal');
SELECT pg_temp.check(:'s_vat_exempt_amount'::numeric = 3.75 AND :'s_discount_amount'::numeric = 6.25, 'senior math');
SELECT pg_temp.check(:'s_total_payable'::numeric = 35.00, 'total');
SELECT pg_temp.check(:'s_sale_number'::int = 1, 'sale number');
SELECT pg_temp.check((SELECT loose_tablets = 0 AND boxes_in_stock = 0 FROM dispensary_batches WHERE id = :'early'), 'early used first');
SELECT pg_temp.check((SELECT loose_tablets = 5 AND boxes_in_stock = 1 FROM dispensary_batches WHERE id = :'late'), 'late opened one box');

\echo ===== insufficient stock rolls back everything
SELECT pg_temp.expect_error($$SELECT dispense_sale('b0000000-0000-4000-8000-00000000000b', '[{"medicine_name":"Vitamin C 500mg","quantity":5},{"medicine_name":"Paracetamol 500mg","quantity":999}]')$$, 'insufficient_stock%');
SELECT pg_temp.check((SELECT loose_tablets FROM dispensary_batches WHERE id = :'rx') = 90, 'vitamin C unchanged');
SELECT pg_temp.expect_error($$SELECT dispense_sale('b0000000-0000-4000-8000-00000000000b', '[{"medicine_name":"A","quantity":1},{"medicine_name":"a","quantity":1}]')$$, 'duplicate_item');

\echo ===== adjust needs a reason; other clinics cannot touch it
SELECT pg_temp.expect_error($$SELECT dispensary_adjust_stock('$$ || :'late' || $$', 0, 0, '  ')$$, 'reason_required');
SELECT pg_temp.check(boxes_in_stock = 1 AND loose_tablets = 3, 'adjusted') FROM dispensary_adjust_stock(:'late', 1, 3, 'Counted shelf');
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', false);
SELECT pg_temp.expect_error($$SELECT dispensary_open_box('$$ || :'late' || $$')$$, 'forbidden');
SELECT pg_temp.check((SELECT count(*) = 0 FROM dispensary_sales WHERE clinic_id = 'b0000000-0000-4000-8000-00000000000b'), 'clinic A sees no B sales');
RESET ROLE;
SELECT pg_temp.check((SELECT count(*) >= 5 FROM audit_logs WHERE action LIKE 'dispensary.%' AND clinic_id = :B), 'audited');
UPDATE clinics SET billing_vat_registered = FALSE WHERE id = :B;
\echo ===== 018 OK
