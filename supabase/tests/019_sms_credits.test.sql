-- Prepaid SMS credits tests. Run after 018 with supabase/tests/run-local.sh.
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
\set C '''c0000000-0000-4000-8000-00000000000c'''
DELETE FROM sms_credit_ledger;
UPDATE clinics SET sms_credits_balance = 0, status = 'active';

\echo ===== only the service role spends, refunds or adjusts
SET ROLE anon;
SELECT pg_temp.expect_error($$SELECT spend_sms_credits('b0000000-0000-4000-8000-00000000000b','BK-NTF001','confirmation')$$, 'permission denied%');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000b1', false);
SELECT pg_temp.expect_error($$SELECT spend_sms_credits('b0000000-0000-4000-8000-00000000000b','BK-NTF001','confirmation')$$, 'permission denied%');
SELECT pg_temp.expect_error($$SELECT refund_sms_credits('b0000000-0000-4000-8000-00000000000b','BK-NTF001','confirmation')$$, 'permission denied%');
SELECT pg_temp.expect_error($$SELECT adjust_sms_credits('b0000000-0000-4000-8000-00000000000b', 1000, 'free')$$, 'permission denied%');
UPDATE clinics SET sms_credits_balance = 9999 WHERE id = 'b0000000-0000-4000-8000-00000000000b';
RESET ROLE;
SELECT pg_temp.check(sms_credits_balance = 0, 'owner cannot write own balance') FROM clinics WHERE id = :B;

\echo ===== adjust validates
SET ROLE service_role;
SELECT pg_temp.expect_error($$SELECT adjust_sms_credits('b0000000-0000-4000-8000-00000000000b', 10, '  ')$$, 'note_required');
SELECT pg_temp.expect_error($$SELECT adjust_sms_credits('b0000000-0000-4000-8000-00000000000b', 0, 'x')$$, 'invalid_delta');
SELECT pg_temp.expect_error($$SELECT adjust_sms_credits('b0000000-0000-4000-8000-00000000000b', -1, 'x')$$, 'insufficient_balance');
SELECT pg_temp.expect_error($$SELECT adjust_sms_credits('ffffffff-0000-4000-8000-00000000000b', 1, 'x')$$, 'not_found');
SELECT pg_temp.check(adjust_sms_credits('b0000000-0000-4000-8000-00000000000b', 3, 'Goodwill') = 3, 'adjust +3');

\echo ===== spend before send, never below zero, confirmation charged once
SELECT pg_temp.expect_error($$SELECT spend_sms_credits('b0000000-0000-4000-8000-00000000000b','BK-NTF001','top_up')$$, 'invalid_reason');
SELECT pg_temp.expect_error($$SELECT spend_sms_credits('b0000000-0000-4000-8000-00000000000b','BK-NTF001','confirmation',0)$$, 'invalid_credits');
SELECT pg_temp.expect_error($$SELECT spend_sms_credits('b0000000-0000-4000-8000-00000000000b','BK-NOPE','confirmation')$$, 'not_found');
SELECT pg_temp.expect_error($$SELECT spend_sms_credits('c0000000-0000-4000-8000-00000000000c','BK-NTF001','confirmation')$$, 'not_found');
SELECT pg_temp.check(spend_sms_credits(:B,'BK-NTF001','confirmation',2) = 1, 'two-part SMS costs 2');
SELECT pg_temp.check(spend_sms_credits(:B,'BK-NTF001','confirmation') IS NULL, 'confirmation not charged twice');
SELECT pg_temp.check(spend_sms_credits(:B,'BK-REM001','reminder',2) IS NULL, 'not enough credits: no send');
SELECT pg_temp.check(spend_sms_credits(:B,'BK-REM001','reminder') = 0, 'reminder spends last credit');
SELECT pg_temp.check(spend_sms_credits(:B,'BK-REM002','reminder') IS NULL, 'empty balance: no send');

\echo ===== refunds only give back an outstanding spend
SELECT pg_temp.check(refund_sms_credits(:B,'BK-NTF001','confirmation') = 2, 'refund gives back 2');
SELECT pg_temp.check(refund_sms_credits(:B,'BK-NTF001','confirmation') IS NULL, 'no double refund');
SELECT pg_temp.check(refund_sms_credits(:B,'BK-REM002','reminder') IS NULL, 'nothing to refund');
SELECT pg_temp.check(spend_sms_credits(:B,'BK-NTF001','confirmation') = 1, 'retry after refund may spend again');
RESET ROLE;
SELECT pg_temp.check(sms_credits_balance = 1, 'balance 1') FROM clinics WHERE id = :B;
SELECT pg_temp.check(
  (SELECT sum(delta) FROM sms_credit_ledger WHERE clinic_id = :B) = 1
  AND (SELECT balance_after FROM sms_credit_ledger WHERE clinic_id = :B ORDER BY created_at DESC, id DESC LIMIT 1) = 1,
  'ledger sums to balance');
SELECT pg_temp.check(count(*) = 1, 'refund row notes the reason') FROM sms_credit_ledger
WHERE clinic_id = :B AND reason = 'refund' AND note = 'confirmation' AND delta = 2;

\echo ===== suspended clinics cannot spend
UPDATE clinics SET status = 'suspended' WHERE id = :B;
SET ROLE service_role;
SELECT pg_temp.check(spend_sms_credits(:B,'BK-REM002','reminder') IS NULL, 'suspended: no spend');
RESET ROLE;
UPDATE clinics SET status = 'active' WHERE id = :B;

\echo ===== reminders follow the balance
UPDATE appointments SET reminder_sent_at = NULL WHERE booking_ref = 'BK-REM003';
SET ROLE service_role;
CREATE TEMP TABLE d19 AS SELECT (now() AT TIME ZONE 'Asia/Manila')::date + 1 AS day;
SELECT pg_temp.check(count(*) = 0, 'C without credits or email: not due') FROM d19, due_reminder_rows(d19.day) r WHERE r.booking_ref = 'BK-REM003';
RESET ROLE;
UPDATE clinics SET sms_credits_balance = 5 WHERE id = :C;
SET ROLE service_role;
SELECT pg_temp.check(r.sms_addon_enabled, 'C with credits: due for SMS') FROM d19, due_reminder_rows(d19.day) r WHERE r.booking_ref = 'BK-REM003';
RESET ROLE;

\echo ===== owners read their ledger, others do not
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000b1', false);
SELECT pg_temp.check(count(*) > 0 AND bool_and(clinic_id = 'b0000000-0000-4000-8000-00000000000b'), 'owner B reads own ledger') FROM sms_credit_ledger;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.check(count(*) = 0, 'secretary reads no ledger') FROM sms_credit_ledger;
SELECT pg_temp.expect_error($$INSERT INTO sms_credit_ledger (clinic_id, delta, balance_after, reason) VALUES ('b0000000-0000-4000-8000-00000000000b', 100, 100, 'top_up')$$, '%row-level security%');
RESET ROLE;

\echo ===== starting balance for the old add-on is granted once
DELETE FROM sms_credit_ledger WHERE clinic_id = :C;
UPDATE clinics SET sms_addon_enabled = true, sms_credits_balance = 0 WHERE id = :C;
\ir ../migrations/019_sms_credits.sql
\ir ../migrations/019_sms_credits.sql
SELECT pg_temp.check(sms_credits_balance = 500, 'C starts with 500 once') FROM clinics WHERE id = :C;
SELECT pg_temp.check(count(*) = 1, 'one starting_balance row') FROM sms_credit_ledger WHERE clinic_id = :C AND reason = 'starting_balance';
\echo ===== 019 OK
