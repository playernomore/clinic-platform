-- 032 SQL tests: Reports and Billing as add-ons, owner add-on orders paid through an invoice.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE pattern THEN RAISE EXCEPTION 'expected % got %', pattern, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', pattern, sql;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;
RESET ROLE;
\set A '''a0000000-0000-4000-8000-00000000000a'''
\set INV '''32000000-0000-4000-8000-000000000001'''

\echo ===== Reports and Billing are in the catalog at 990/mo
SELECT pg_temp.check(count(*) = 2 AND bool_and(price_php = 990 AND billing_type = 'recurring'), 'catalog')
FROM upgrade_catalog WHERE code IN ('addon_reports', 'addon_billing');

\echo ===== an order: one invoice, several lines, one proof
UPDATE clinics SET reports_addon_enabled = FALSE, billing_addon_enabled = FALSE WHERE id = :A;
INSERT INTO sales_invoices (id, kind, status, clinic_id, bill_to_name) VALUES (:INV, 'invoice', 'sent', :A, 'Clinic A');
INSERT INTO sales_invoice_items (invoice_id, code, description, billing_type, quantity, unit_price_php, sort_order) VALUES
  (:INV, 'addon_reports', 'Reports', 'recurring', 1, 990, 1),
  (:INV, 'addon_billing', 'Billing', 'recurring', 1, 990, 2),
  (:INV, 'addon_sms_500', '500 SMS', 'prepaid', 2, 500, 3);
INSERT INTO addon_orders (clinic_id, invoice_id, amount_php, method, reference, paid_on, proof_path)
VALUES (:A, :INV, 2980, 'gcash', '1234567', current_date, 'a0000000-0000-4000-8000-00000000000a/x.png');
SELECT pg_temp.expect_error($$INSERT INTO sales_invoices (id, kind, status, clinic_id, bill_to_name) VALUES ('32000000-0000-4000-8000-000000000002', 'invoice', 'sent', 'a0000000-0000-4000-8000-00000000000a', 'A');
  INSERT INTO addon_orders (clinic_id, invoice_id, amount_php, method, reference, paid_on, proof_path)
  VALUES ('a0000000-0000-4000-8000-00000000000a', '32000000-0000-4000-8000-000000000002', 990, 'gcash', '1234567', current_date, 'a/y.png')$$,
  '%uq_addon_orders_pending%');
SELECT pg_temp.expect_error($$UPDATE addon_orders SET status = 'rejected' WHERE invoice_id = '32000000-0000-4000-8000-000000000001'$$, '%check%');

\echo ===== owners read their orders; nobody else, and nobody writes directly
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', false);
SELECT pg_temp.check(count(*) = 1, 'owner A sees order') FROM addon_orders WHERE clinic_id = :A;
UPDATE addon_orders SET status = 'cancelled' WHERE clinic_id = :A;
SELECT pg_temp.check(status = 'pending', 'owner cannot change it') FROM addon_orders WHERE clinic_id = :A;
SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.check(count(*) = 0, 'owner C sees nothing') FROM addon_orders WHERE clinic_id = :A;
RESET ROLE;

\echo ===== paying the invoice turns every line on once
SELECT pay_sales_invoice(:INV, '1234567', NULL);
SELECT pay_sales_invoice(:INV, '1234567', NULL);
SELECT pg_temp.check(reports_addon_enabled AND billing_addon_enabled AND clinic_has_reports(id) AND clinic_has_billing(id), 'flags on')
FROM clinics WHERE id = :A;
SELECT pg_temp.check(count(*) = 3, 'three upgrades, applied once') FROM clinic_upgrades WHERE invoice_item_id IN (SELECT id FROM sales_invoice_items WHERE invoice_id = :INV);
SELECT pg_temp.check(count(*) = 2, 'both in MRR') FROM clinic_addons WHERE clinic_id = :A AND code IN ('addon_reports', 'addon_billing');
UPDATE addon_orders SET status = 'paid', reviewed_at = now(), reviewed_by = 'VELTY Admin' WHERE invoice_id = :INV;

\echo ===== removing Reports switches it off
SELECT remove_clinic_addon(:A, 'addon_reports', 1, NULL);
SELECT pg_temp.check(NOT reports_addon_enabled AND billing_addon_enabled, 'reports off, billing on') FROM clinics WHERE id = :A;
SELECT remove_clinic_addon(:A, 'addon_billing', 1, NULL);

\echo ===== clean up
DELETE FROM addon_orders WHERE clinic_id = :A;
DELETE FROM sms_credit_ledger WHERE clinic_id = :A AND upgrade_id IN (SELECT id FROM clinic_upgrades WHERE clinic_id = :A AND invoice_item_id IS NOT NULL);
UPDATE clinics SET sms_credits_balance = sms_credits_balance - 1000 WHERE id = :A;
DELETE FROM clinic_upgrades WHERE clinic_id = :A AND code IN ('addon_reports', 'addon_billing', 'addon_sms_500') AND applied_at > now() - interval '1 hour';
DELETE FROM sales_invoices WHERE id IN (:INV, '32000000-0000-4000-8000-000000000002');

\echo ===== 032 OK
