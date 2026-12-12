-- 035 SQL tests: Online payments add-on. Keys are service role only; a paid link is applied once.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE pattern THEN RAISE EXCEPTION 'expected % got %', pattern, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', pattern, sql;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;
RESET ROLE;
\set B '''b0000000-0000-4000-8000-00000000000b'''
\set P '''e3500000-0000-4000-8000-000000000001'''
\set V '''e3500000-0000-4000-8000-0000000000a1'''
\set BILL '''e3500000-0000-4000-8000-0000000000b1'''

\echo ===== the add-on switches has_online_payments on and off
SELECT apply_clinic_upgrade(:B, 'addon_online_payments');
SELECT pg_temp.check(has_online_payments, 'online payments on') FROM clinics WHERE id = :B;
SELECT apply_clinic_upgrade(:B, 'service_payment_setup');
SELECT remove_clinic_addon(:B, 'addon_online_payments');
SELECT pg_temp.check(NOT has_online_payments, 'online payments off') FROM clinics WHERE id = :B;
SELECT apply_clinic_upgrade(:B, 'addon_online_payments');

\echo ===== keys: service role only, never members (not even the owner)
INSERT INTO clinic_payment_accounts (clinic_id, mode, public_key, secret_key_enc, secret_key_last4, webhook_id, webhook_secret_enc)
VALUES (:B, 'test', 'pk_test_abcdefgh1234', 'v1.iv.tag.data', 'ab12', 'hook_test1', 'v1.iv.tag.data');
SELECT pg_temp.expect_error($$INSERT INTO clinic_payment_accounts (clinic_id, mode, public_key, secret_key_enc, secret_key_last4, webhook_id, webhook_secret_enc)
  VALUES ('a0000000-0000-4000-8000-00000000000a', 'live', 'pk_test_abcdefgh1234', 'v1.x', 'ab12', 'hook_1', 'v1.x')$$, '%clinic_payment_accounts%check%');
SELECT pg_temp.expect_error($$INSERT INTO clinic_payment_accounts (clinic_id, mode, public_key, secret_key_enc, secret_key_last4, webhook_id, webhook_secret_enc)
  VALUES ('a0000000-0000-4000-8000-00000000000a', 'test', 'pk_test_abcdefgh1234', 'sk_test_plain', 'ab12', 'hook_1', 'v1.x')$$, '%clinic_payment_accounts%check%');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.check(count(*) = 0, 'members cannot see keys') FROM clinic_payment_accounts;
RESET ROLE;

\echo ===== a bill with a pay link; the payment is applied once and marks the visit paid
UPDATE clinics SET billing_addon_enabled = true WHERE id = :B;
INSERT INTO patients (id, clinic_id, full_name, mobile_number) VALUES (:P, :B, 'Online Payer', '09190003501') ON CONFLICT DO NOTHING;
INSERT INTO appointments (id, clinic_id, patient_id, scheduled_at, visit_type, status)
VALUES (:V, :B, :P, '2025-02-05 09:00+08', 'walk_in', 'completed') ON CONFLICT DO NOTHING;
INSERT INTO visit_bills (id, clinic_id, appointment_id, patient_id, gross_php, patient_due_php, paid_php, payment_method)
VALUES (:BILL, :B, :V, :P, 800, 800, 0, 'unpaid');
INSERT INTO bill_payment_links (clinic_id, bill_id, amount_php, mode, checkout_session_id, checkout_url)
VALUES (:B, :BILL, 800, 'test', 'cs_test_035a', 'https://checkout.paymongo.com/cs_test_035a');
SELECT pg_temp.expect_error($$INSERT INTO bill_payment_links (clinic_id, bill_id, amount_php, mode, checkout_session_id, checkout_url)
  VALUES ('b0000000-0000-4000-8000-00000000000b', 'e3500000-0000-4000-8000-0000000000b1', 5, 'test', 'cs_test_035b', 'https://x')$$, '%check%');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.check(count(*) = 1, 'members see the link') FROM bill_payment_links WHERE bill_id = :BILL;
SELECT pg_temp.expect_error($$SELECT record_online_bill_payment('cs_test_035a', 'pay_test035', 800)$$, '%permission denied%');
UPDATE bill_payment_links SET status = 'cancelled';
SELECT pg_temp.check(count(*) = 1, 'members cannot change links') FROM bill_payment_links WHERE bill_id = :BILL AND status = 'open';
RESET ROLE;

SELECT pg_temp.expect_error($$SELECT record_online_bill_payment('cs_unknown', 'pay_test035', 800)$$, 'not_found');
SELECT record_online_bill_payment('cs_test_035a', 'pay_test035', 800);
SELECT record_online_bill_payment('cs_test_035a', 'pay_test035', 800);
SELECT pg_temp.check(paid_php = 800 AND payment_method = 'online', 'bill paid once, by online') FROM visit_bills WHERE id = :BILL;
SELECT pg_temp.check(is_paid, 'visit marked paid') FROM appointments WHERE id = :V;
SELECT pg_temp.check(status = 'paid' AND paymongo_payment_id = 'pay_test035', 'link paid') FROM bill_payment_links WHERE checkout_session_id = 'cs_test_035a';
SELECT pg_temp.check(last_paid_at IS NOT NULL, 'last payment kept') FROM clinic_payment_accounts WHERE clinic_id = :B;
SELECT pg_temp.check(count(*) = 1, 'one audit row') FROM audit_logs WHERE action = 'billing.paid_online' AND target_id = :BILL;

\echo ===== clean up
DELETE FROM bill_payment_links WHERE bill_id = :BILL;
DELETE FROM visit_bills WHERE id = :BILL;
DELETE FROM appointments WHERE id = :V;
DELETE FROM patients WHERE id = :P;
DELETE FROM clinic_payment_accounts WHERE clinic_id = :B;
SELECT remove_clinic_addon(:B, 'addon_online_payments');
