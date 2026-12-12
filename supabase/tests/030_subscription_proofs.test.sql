-- 030 SQL tests: owner-submitted payment proofs.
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
\set B '''b0000000-0000-4000-8000-00000000000b'''

\echo ===== a proof needs an image path, and one waits for review at a time
SELECT pg_temp.expect_error($$INSERT INTO subscription_payments (clinic_id, provider, plan_tier, cycle, amount_php) VALUES ('b0000000-0000-4000-8000-00000000000b','proof','B','monthly',4990)$$, '%subscription_payments_proof_check%');
INSERT INTO subscription_payments (id, clinic_id, provider, plan_tier, cycle, amount_php, method, reference, proof_path, submitted_by)
VALUES ('30000000-0000-4000-8000-000000000001', :B, 'proof', 'B', 'monthly', 4990, 'gcash', '1234567890',
        'b0000000-0000-4000-8000-00000000000b/30000000-0000-4000-8000-0000000000aa.png', 'b1000000-0000-4000-8000-0000000000b1');
SELECT pg_temp.expect_error($$INSERT INTO subscription_payments (clinic_id, provider, plan_tier, cycle, amount_php, proof_path) VALUES ('b0000000-0000-4000-8000-00000000000b','proof','B','monthly',4990,'b0000000-0000-4000-8000-00000000000b/x.png')$$, '%uq_subscription_payments_pending_proof%');

\echo ===== owner reads it; secretary does not; nobody writes directly
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000b1', false);
SELECT pg_temp.check(count(*) = 1, 'owner sees proof') FROM subscription_payments WHERE id = '30000000-0000-4000-8000-000000000001';
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.check(count(*) = 0, 'secretary does not') FROM subscription_payments WHERE id = '30000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect_error($$SELECT apply_subscription_payment('30000000-0000-4000-8000-000000000001')$$, 'permission denied%');
RESET ROLE;

\echo ===== approving uses the normal payment path
SELECT pg_temp.check(status = 'paid' AND receipt_number LIKE 'VC-%' AND period_end IS NOT NULL, 'approved')
FROM apply_subscription_payment('30000000-0000-4000-8000-000000000001', now(), NULL, 'gcash');
SELECT pg_temp.check(status = 'active' AND paid_until IS NOT NULL, 'clinic active') FROM clinics WHERE id = :B;
\echo a new proof can be sent once the last one is reviewed
INSERT INTO subscription_payments (clinic_id, provider, plan_tier, cycle, amount_php, proof_path)
VALUES (:B, 'proof', 'B', 'monthly', 4990, 'b0000000-0000-4000-8000-00000000000b/30000000-0000-4000-8000-0000000000bb.png');
UPDATE subscription_payments SET status = 'failed', failure_reason = 'Amount not received' WHERE clinic_id = :B AND provider = 'proof' AND status = 'pending';
SELECT pg_temp.check(public = FALSE AND file_size_limit = 5242880, 'private bucket') FROM storage.buckets WHERE id = 'subscription-proofs';
DELETE FROM subscription_payments WHERE clinic_id = :B AND provider = 'proof';
UPDATE clinics SET paid_until = NULL, billing_cycle = NULL WHERE id = :B;

\echo ===== 030 OK
