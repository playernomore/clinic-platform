-- Billing add-on tests. Run after 008 with supabase/tests/run-local.sh.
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

\echo ===== discount math
SELECT pg_temp.check(c.vat_exempt = 0 AND c.discount = 0 AND c.due = 1000, 'regular') FROM compute_visit_bill(1000, 0, false, false) c;
SELECT pg_temp.check(c.discount = 200 AND c.due = 800, 'senior non-VAT') FROM compute_visit_bill(1000, 0, true, false) c;
SELECT pg_temp.check(c.discount = 60 AND c.due = 240, 'senior after HMO') FROM compute_visit_bill(1000, 700, true, false) c;
SELECT pg_temp.check(c.vat_exempt = 107.14 AND c.discount = 178.57 AND c.due = 714.29, 'senior VAT-registered') FROM compute_visit_bill(1000, 0, true, true) c;
SELECT pg_temp.check(c.due = 0 AND c.discount = 0, 'fully covered by HMO') FROM compute_visit_bill(800, 800, true, false) c;

INSERT INTO patients (id, clinic_id, full_name, mobile_number, senior_pwd_id) VALUES
  ('e9000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'B1', '09190000001', NULL),
  ('e9000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-00000000000b', 'B2', '09190000002', 'SC-9')
ON CONFLICT DO NOTHING;
INSERT INTO appointments (id, clinic_id, patient_id, scheduled_at, visit_type, status) VALUES
  ('e9000000-0000-4000-8000-0000000000a1','b0000000-0000-4000-8000-00000000000b','e9000000-0000-4000-8000-000000000001','2025-02-03 09:00+08','walk_in','completed'),
  ('e9000000-0000-4000-8000-0000000000a2','b0000000-0000-4000-8000-00000000000b','e9000000-0000-4000-8000-000000000002','2025-02-03 10:00+08','walk_in','completed'),
  ('e9000000-0000-4000-8000-0000000000a3','b0000000-0000-4000-8000-00000000000b','e9000000-0000-4000-8000-000000000001','2025-02-04 10:00+08','online_booking','scheduled')
ON CONFLICT DO NOTHING;

\echo ===== add-on gate
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000c1', false); -- secretary B
SELECT pg_temp.expect_error($$SELECT record_visit_bill('e9000000-0000-4000-8000-0000000000a1', 500, 'cash')$$, 'addon_required');
RESET ROLE;
UPDATE clinics SET billing_addon_enabled = true WHERE slug = 'demo-tier-b';

\echo ===== secretary bills visits
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.expect_error($$SELECT record_visit_bill('e9000000-0000-4000-8000-0000000000a3', 500, 'cash')$$, 'invalid_status');
SELECT pg_temp.expect_error($$SELECT record_visit_bill('e9000000-0000-4000-8000-0000000000a1', -1, 'cash')$$, 'invalid_amount');
SELECT pg_temp.expect_error($$SELECT record_visit_bill('e9000000-0000-4000-8000-0000000000a1', 500, 'bitcoin')$$, 'invalid_method');
SELECT pg_temp.expect_error($$SELECT record_visit_bill('e9000000-0000-4000-8000-0000000000a1', 500, 'hmo', NULL, NULL, NULL, NULL, 300)$$, 'hmo_provider_required');
SELECT pg_temp.expect_error($$SELECT record_visit_bill('e9000000-0000-4000-8000-0000000000a1', 500, 'hmo', NULL, NULL, 'Maxicare', NULL, 600)$$, 'invalid_hmo_amount');

CREATE TEMP TABLE b1 AS SELECT * FROM record_visit_bill('e9000000-0000-4000-8000-0000000000a1', 500, 'cash', NULL, 'OR-1001');
SELECT pg_temp.check(patient_due_php = 500 AND paid_php = 500 AND discount_php = 0 AND hmo_claim_status IS NULL, 'regular cash bill') FROM b1;
SELECT pg_temp.expect_error($$SELECT record_visit_bill('e9000000-0000-4000-8000-0000000000a1', 500, 'cash')$$, 'already_billed');

-- Senior from the chart, HMO covers 700 of 1000: 20% of the 300 share.
CREATE TEMP TABLE b2 AS SELECT * FROM record_visit_bill('e9000000-0000-4000-8000-0000000000a2', 1000, 'mixed', NULL, 'OR-1002', 'Maxicare', 'LOA-55', 700);
SELECT pg_temp.check(senior_pwd_id = 'SC-9' AND discount_php = 60 AND patient_due_php = 240 AND hmo_claim_status = 'pending', 'senior HMO bill') FROM b2;
SELECT pg_temp.check(fee_php = 940, 'appointment fee = HMO + patient due') FROM appointments WHERE id = 'e9000000-0000-4000-8000-0000000000a2';
SELECT pg_temp.check(count(*) = 2, 'secretary reads bills') FROM visit_bills WHERE clinic_id = 'b0000000-0000-4000-8000-00000000000b';

\echo ===== claims
SELECT pg_temp.check(set_hmo_claim_status('b0000000-0000-4000-8000-00000000000b', ARRAY(SELECT id FROM visit_bills WHERE clinic_id = 'b0000000-0000-4000-8000-00000000000b'), 'submitted', '2025-02-10') = 1, 'only HMO bill changes');
SELECT pg_temp.check(hmo_claim_status = 'submitted' AND hmo_submitted_on = '2025-02-10', 'submitted') FROM visit_bills WHERE id = (SELECT id FROM b2);
SELECT pg_temp.check(set_hmo_claim_status('b0000000-0000-4000-8000-00000000000b', ARRAY(SELECT id FROM b2), 'paid', '2025-03-01') = 1, 'paid');
SELECT pg_temp.check(hmo_claim_status = 'paid' AND hmo_submitted_on = '2025-02-10' AND hmo_settled_on = '2025-03-01', 'settled date') FROM visit_bills WHERE id = (SELECT id FROM b2);
SELECT pg_temp.expect_error($$SELECT set_hmo_claim_status('b0000000-0000-4000-8000-00000000000b', ARRAY[]::uuid[], 'paid')$$, 'invalid_selection');

\echo ===== void and rebill
SELECT pg_temp.expect_error($$SELECT void_visit_bill((SELECT id FROM b1), 'x')$$, 'invalid_reason');
SELECT pg_temp.check(voided_at IS NOT NULL, 'voided') FROM void_visit_bill((SELECT id FROM b1), 'Wrong amount');
SELECT pg_temp.check(fee_php IS NULL, 'fee cleared on void') FROM appointments WHERE id = 'e9000000-0000-4000-8000-0000000000a1';
SELECT pg_temp.expect_error($$SELECT void_visit_bill((SELECT id FROM b1), 'again please')$$, 'already_voided');
SELECT pg_temp.check(patient_due_php = 450, 'rebill') FROM record_visit_bill('e9000000-0000-4000-8000-0000000000a1', 450, 'ewallet');
SELECT pg_temp.check(count(*) = 3, 'old bill kept') FROM visit_bills WHERE appointment_id IN ('e9000000-0000-4000-8000-0000000000a1','e9000000-0000-4000-8000-0000000000a2');

\echo ===== other clinics and roles
SELECT pg_temp.expect_error($$SELECT set_billing_vat_registered('b0000000-0000-4000-8000-00000000000b', true)$$, 'forbidden');
SELECT set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-0000000000a1', false); -- owner A
SELECT pg_temp.check(count(*) = 0, 'RLS hides other clinic bills') FROM visit_bills WHERE clinic_id = 'b0000000-0000-4000-8000-00000000000b';
SELECT pg_temp.expect_error($$SELECT record_visit_bill('e9000000-0000-4000-8000-0000000000a2', 1, 'cash')$$, 'not_found');
SELECT pg_temp.expect_error($$SELECT set_hmo_claim_status('b0000000-0000-4000-8000-00000000000b', ARRAY(SELECT gen_random_uuid()), 'paid')$$, 'not_found');
SELECT pg_temp.expect_error($$INSERT INTO visit_bills (clinic_id, appointment_id, patient_id, gross_php, patient_due_php, payment_method) VALUES ('a0000000-0000-4000-8000-00000000000a','e9000000-0000-4000-8000-0000000000a2','e9000000-0000-4000-8000-000000000002',1,1,'cash')$$, '%row-level security%');

\echo ===== VAT-registered owner setting
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000b1', false); -- owner B
SELECT set_billing_vat_registered('b0000000-0000-4000-8000-00000000000b', true);
RESET ROLE;
SELECT pg_temp.check(billing_vat_registered, 'vat flag') FROM clinics WHERE slug = 'demo-tier-b';
SELECT pg_temp.check(count(*) >= 4, 'audit rows') FROM audit_logs WHERE action LIKE 'billing.%';
UPDATE clinics SET billing_addon_enabled = false, billing_vat_registered = false WHERE slug = 'demo-tier-b';
SELECT pg_temp.check(NOT clinic_has_billing('a0000000-0000-4000-8000-00000000000a'), 'A off by default');
UPDATE clinics SET reports_addon_enabled = false WHERE slug = 'demo-tier-c';
SELECT pg_temp.check(NOT clinic_has_reports('c0000000-0000-4000-8000-00000000000c'), 'Package C needs the Reports flag now');
UPDATE clinics SET reports_addon_enabled = true WHERE slug = 'demo-tier-c';
\echo ===== 009 OK
