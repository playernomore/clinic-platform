-- 015 SQL tests: lab requests, MedCert codes + public verification, doctor
-- credentials. Run after 004 (its doctor and secretary) with run-local.sh.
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

\set DOC '''b1000000-0000-4000-8000-0000000000d1'''
\set SEC '''b1000000-0000-4000-8000-0000000000c1'''
\set APPT '''e3000000-0000-4000-8000-000000000004'''

\echo ===== masking
SELECT pg_temp.check(mask_initials('Juan dela Cruz') = 'J. D. C.', 'initials');
SELECT pg_temp.check(mask_initials('  ana  ') = 'A.', 'single name');
SELECT pg_temp.check(mask_initials(NULL) = '', 'null');

\echo ===== doctor saves credentials; secretary cannot
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :DOC, false);
SELECT pg_temp.check(prc_number = '0123456' AND display_name = 'Dra. Liza Reyes, MD', 'doctor updates self')
FROM update_doctor_profile((SELECT id FROM clinic_members WHERE user_id = :DOC AND clinic_id = 'b0000000-0000-4000-8000-00000000000b'),
  'Dra. Liza Reyes, MD', '0123456', 'PTR 2026-1234', 'S2-998877', 'Pediatrics');
SELECT pg_temp.expect_error($$SELECT update_doctor_profile((SELECT id FROM clinic_members WHERE user_id = 'b1000000-0000-4000-8000-0000000000d1' AND clinic_id = 'b0000000-0000-4000-8000-00000000000b'),
  'X', 'abc', NULL, NULL, NULL)$$, 'invalid_prc');
SELECT pg_temp.expect_error($$SELECT update_clinic_rx_details('b0000000-0000-4000-8000-00000000000b', 'Addr', '0917')$$, 'forbidden');
SELECT set_config('request.jwt.claim.sub', :SEC, false);
SELECT pg_temp.expect_error($$SELECT update_doctor_profile((SELECT id FROM clinic_members WHERE user_id = 'b1000000-0000-4000-8000-0000000000d1' AND clinic_id = 'b0000000-0000-4000-8000-00000000000b'),
  'X', NULL, NULL, NULL, NULL)$$, 'forbidden');
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-0000000000b1', false);
SELECT update_clinic_rx_details('b0000000-0000-4000-8000-00000000000b', ' 12 Rizal St, San Fernando ', '(045) 123 4567');
RESET ROLE;
SELECT pg_temp.check((SELECT clinic_address = '12 Rizal St, San Fernando' FROM clinics WHERE id = 'b0000000-0000-4000-8000-00000000000b'), 'rx address');

\echo ===== lab request and certificate
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :DOC, false);
SELECT pg_temp.check(record_type = 'lab_request' AND cert_code IS NULL, 'lab request')
FROM save_clinical_note(:APPT, 'lab_request', 'Lab request', 'CBC, Urinalysis');
SELECT pg_temp.expect_error($$SELECT save_clinical_note('e3000000-0000-4000-8000-000000000004', 'prescription', 'Rx', 'x', 3)$$, 'invalid_rest_days');
SELECT pg_temp.expect_error($$SELECT save_clinical_note('e3000000-0000-4000-8000-000000000004', 'medical_cert', 'MC', 'x', 400)$$, 'invalid_rest_days');
SELECT cert_code AS code FROM save_clinical_note(:APPT, 'medical_cert', 'Medical certificate', 'Fit to return after rest.', 3) \gset
SELECT pg_temp.check(:'code' ~ '^[A-Z2-9]{12}$', 'code format');
RESET ROLE;

\echo ===== public verification shows only safe fields
SET ROLE anon;
SELECT verify_medical_cert('demo-tier-b', :'code') AS v \gset
SELECT pg_temp.check((:'v')::jsonb->>'valid' = 'true', 'valid');
SELECT pg_temp.check((:'v')::jsonb->>'prc_number' = '0123456' AND (:'v')::jsonb->>'doctor_name' = 'Dra. Liza Reyes, MD', 'doctor + PRC');
SELECT pg_temp.check(((:'v')::jsonb->>'rest_days')::int = 3, 'rest days');
SELECT pg_temp.check((:'v')::jsonb->>'patient_initials' ~ '^([A-Z]\. ?)+$', 'initials only');
SELECT pg_temp.check(NOT ((:'v')::jsonb ? 'patient_name') AND NOT ((:'v')::jsonb ? 'clinical_notes'), 'no sensitive keys');
SELECT pg_temp.check(position('Fit to return' IN :'v') = 0, 'no note text');
SELECT pg_temp.check(verify_medical_cert('demo-tier-a', :'code')->>'valid' = 'false', 'other clinic slug');
SELECT pg_temp.check(verify_medical_cert('demo-tier-b', 'AAAAAAAAAAAA')->>'valid' = 'false', 'unknown code');
SELECT pg_temp.check(verify_medical_cert('demo-tier-b', 'x'' OR 1=1')->>'valid' = 'false', 'bad input');
SELECT pg_temp.expect_error($$SELECT count(*) FROM medical_records$$, '%permission denied%');
RESET ROLE;

\echo ===== secretaries still cannot read note text
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :SEC, false);
SELECT pg_temp.check((SELECT count(*) = 0 FROM medical_records WHERE record_type IN ('lab_request', 'medical_cert') AND clinical_notes IS NOT NULL), 'hidden from front desk');
RESET ROLE;
\echo ===== 015 OK
