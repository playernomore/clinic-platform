-- 034 SQL tests: add-on orders paid by card (PayMongo) need no proof and never block a proof order.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE pattern THEN RAISE EXCEPTION 'expected % got %', pattern, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', pattern, sql;
END $$;
RESET ROLE;
\set A '''a0000000-0000-4000-8000-00000000000a'''
\set I1 '''34000000-0000-4000-8000-000000000001'''
\set I2 '''34000000-0000-4000-8000-000000000002'''
\set I3 '''34000000-0000-4000-8000-000000000003'''

INSERT INTO sales_invoices (id, kind, status, clinic_id, bill_to_name) VALUES
  (:I1, 'invoice', 'sent', :A, 'A'), (:I2, 'invoice', 'sent', :A, 'A'), (:I3, 'invoice', 'sent', :A, 'A');

\echo ===== a card order needs no proof; a proof order still does
INSERT INTO addon_orders (clinic_id, invoice_id, amount_php, method, reference, paid_on, checkout_session_id)
VALUES (:A, :I1, 990, 'online', 'PayMongo', current_date, 'cs_test_1');
SELECT pg_temp.expect_error($$INSERT INTO addon_orders (clinic_id, invoice_id, amount_php, method, reference, paid_on)
  VALUES ('a0000000-0000-4000-8000-00000000000a', '34000000-0000-4000-8000-000000000003', 990, 'gcash', '1234567', current_date)$$,
  '%addon_orders_proof_or_online%');

\echo ===== an unfinished card checkout does not block a GCash proof
INSERT INTO addon_orders (clinic_id, invoice_id, amount_php, method, reference, paid_on, proof_path)
VALUES (:A, :I2, 990, 'gcash', '1234567', current_date, 'a/x.png');
SELECT pg_temp.check(count(*) = 2, 'both pending') FROM addon_orders WHERE clinic_id = :A AND status = 'pending';

\echo ===== a session belongs to one order
SELECT pg_temp.expect_error($$INSERT INTO addon_orders (clinic_id, invoice_id, amount_php, method, reference, paid_on, checkout_session_id)
  VALUES ('a0000000-0000-4000-8000-00000000000a', '34000000-0000-4000-8000-000000000003', 990, 'online', 'PayMongo', current_date, 'cs_test_1')$$,
  '%uq_addon_orders_checkout_session%');

\echo ===== clean up
DELETE FROM addon_orders WHERE clinic_id = :A;
DELETE FROM sales_invoices WHERE id IN (:I1, :I2, :I3);
