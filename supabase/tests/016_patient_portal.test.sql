-- 016 SQL tests: portal links, teleconsult settings, pay-to-unlock documents.
-- Run after 015 (its lab request and medical certificate on appointment 004).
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

\set SEC '''b1000000-0000-4000-8000-0000000000c1'''
\set APPT '''e3000000-0000-4000-8000-000000000004'''
\set PAT '''b2000000-0000-4000-8000-000000000002'''

\echo ===== staff issue links; other clinics and anon cannot
SET ROLE anon;
SELECT pg_temp.expect_error($$SELECT issue_portal_link('b2000000-0000-4000-8000-000000000002')$$, '%permission denied%');
SELECT pg_temp.expect_error($$SELECT count(*) FROM patient_portal_tokens$$, '%permission denied%');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', false);
SELECT pg_temp.expect_error($$SELECT issue_portal_link('b2000000-0000-4000-8000-000000000002')$$, 'forbidden');
SELECT set_config('request.jwt.claim.sub', :SEC, false);
SELECT issue_portal_link(:PAT) AS old_code \gset
SELECT issue_portal_link(:PAT) AS code \gset
SELECT pg_temp.check(:'code' ~ '^[A-Za-z0-9]{16}$' AND :'code' <> :'old_code', 'code format');
RESET ROLE;
SELECT pg_temp.check((SELECT count(*) = 1 FROM patient_portal_tokens WHERE patient_id = :PAT AND revoked_at IS NULL), 'one live link');
SELECT pg_temp.check(position(:'code' IN (SELECT string_agg(code_hash, ',') FROM patient_portal_tokens)) = 0, 'code not stored');

\echo ===== portal view: digits, old link, lockout
SET ROLE anon;
SELECT pg_temp.check(get_patient_portal(:'old_code', '0004')->>'error' = 'not_found', 'old link off');
SELECT get_patient_portal(:'code', '0004') AS p \gset
SELECT pg_temp.check((:'p')::jsonb->>'patient_initials' = 'D. P. D.', 'initials');
SELECT pg_temp.check(jsonb_array_length((:'p')::jsonb->'visits') >= 1, 'visits');
SELECT pg_temp.check(position('Fit to return' IN :'p') = 0 AND position('Demo Patient' IN :'p') = 0, 'no notes or name');
SELECT pg_temp.check((
  SELECT bool_and(d->>'record_type' IN ('prescription', 'lab_request', 'medical_cert')) AND count(*) >= 2
  FROM jsonb_array_elements((:'p')::jsonb->'visits') v, jsonb_array_elements(v->'documents') d
), 'only Rx, lab, cert listed');
SELECT pg_temp.check(get_patient_portal(:'code', '1111')->>'error' = 'wrong_digits', 'wrong digits');
RESET ROLE;

\echo ===== teleconsult settings
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :SEC, false);
SELECT pg_temp.expect_error($$SELECT set_appointment_teleconsult('e3000000-0000-4000-8000-000000000004', 'teleconsult', 'http://meet.google.com/abc', true)$$, 'invalid_url');
SELECT pg_temp.expect_error($$SELECT set_appointment_teleconsult('e3000000-0000-4000-8000-000000000004', 'teleconsult', 'javascript:alert(1)', true)$$, 'invalid_url');
SELECT pg_temp.check(consult_type = 'teleconsult' AND release_docs_on_payment AND meeting_url = 'https://meet.google.com/abc-defg-hij', 'set')
FROM set_appointment_teleconsult(:APPT, 'teleconsult', ' https://meet.google.com/abc-defg-hij ', true);
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', false);
SELECT pg_temp.expect_error($$SELECT set_appointment_paid('e3000000-0000-4000-8000-000000000004', true)$$, 'forbidden');
RESET ROLE;

\echo ===== held documents stay locked until paid
SET ROLE anon;
SELECT get_patient_portal(:'code', '0004') AS p \gset
SELECT pg_temp.check((
  SELECT bool_and((d->>'locked')::boolean) FROM jsonb_array_elements((:'p')::jsonb->'visits') v, jsonb_array_elements(v->'documents') d
  WHERE v->>'id' = 'e3000000-0000-4000-8000-000000000004'
), 'locked');
SELECT pg_temp.check((
  SELECT v->>'meeting_url' = 'https://meet.google.com/abc-defg-hij' FROM jsonb_array_elements((:'p')::jsonb->'visits') v
  WHERE v->>'id' = 'e3000000-0000-4000-8000-000000000004'
), 'meeting link shown');
RESET ROLE;
SELECT id AS rec FROM medical_records WHERE appointment_id = :APPT AND record_type = 'medical_cert' LIMIT 1 \gset
SELECT id AS soap FROM medical_records WHERE appointment_id = :APPT AND record_type = 'soap_note' LIMIT 1 \gset
SET ROLE anon;
SELECT pg_temp.check(portal_document_access(:'code', '0004', :'rec')->>'error' = 'unpaid', 'unpaid blocks');
SELECT pg_temp.check(portal_document_access(:'code', '0004', :'soap')->>'error' = 'not_found', 'SOAP never');
SELECT pg_temp.check(portal_payment_target(:'code', '0004', :APPT)->>'appointment_id' = 'e3000000-0000-4000-8000-000000000004', 'proof target');
SELECT pg_temp.check(portal_payment_target(:'code', '0004', 'e3000000-0000-4000-8000-000000000003')->>'error' = 'not_found', 'other patient visit');
SELECT pg_temp.expect_error($$SELECT record_payment_proof('e3000000-0000-4000-8000-000000000004', 'x')$$, '%permission denied%');
RESET ROLE;
SET ROLE service_role;
SELECT pg_temp.expect_error($$SELECT record_payment_proof('e3000000-0000-4000-8000-000000000004', 'elsewhere/x.png')$$, 'invalid_path');
SELECT record_payment_proof(:APPT, 'b0000000-0000-4000-8000-00000000000b/e3000000-0000-4000-8000-000000000004/p.png');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :SEC, false);
SELECT pg_temp.check(is_paid, 'marked paid') FROM set_appointment_paid(:APPT, true);
RESET ROLE;
SET ROLE anon;
SELECT pg_temp.check(portal_document_access(:'code', '0004', :'rec')->>'record_id' = :'rec', 'unlocked');
SELECT pg_temp.check(portal_payment_target(:'code', '0004', :APPT)->>'error' = 'not_allowed', 'no proof once paid');
RESET ROLE;

\echo ===== a fully paid bill marks the visit paid
UPDATE appointments SET is_paid = FALSE WHERE id = 'e3000000-0000-4000-8000-000000000005';
INSERT INTO visit_bills (clinic_id, appointment_id, patient_id, gross_php, patient_due_php, paid_php, payment_method)
VALUES ('b0000000-0000-4000-8000-00000000000b', 'e3000000-0000-4000-8000-000000000005', 'b2000000-0000-4000-8000-000000000003', 560, 400, 400, 'cash');
SELECT pg_temp.check((SELECT is_paid FROM appointments WHERE id = 'e3000000-0000-4000-8000-000000000005'), 'bill marks paid');

\echo ===== revoke and lockout
SET ROLE anon;
SELECT get_patient_portal(:'code', '1111'), get_patient_portal(:'code', '1111'), get_patient_portal(:'code', '1111'), get_patient_portal(:'code', '1111');
SELECT pg_temp.check(get_patient_portal(:'code', '1111')->>'error' = 'locked', 'locked after 5');
SELECT pg_temp.check(get_patient_portal(:'code', '0004')->>'error' = 'locked', 'stays locked');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :SEC, false);
SELECT revoke_portal_link(:PAT);
RESET ROLE;
SELECT pg_temp.check((SELECT count(*) = 0 FROM patient_portal_tokens WHERE patient_id = :PAT AND revoked_at IS NULL), 'revoked');
SELECT pg_temp.check((SELECT count(*) >= 3 FROM audit_logs WHERE action LIKE 'patient.portal%'), 'audited');
\echo ===== 016 OK
