-- Done-For-You fulfillment tests. Run after 019 with supabase/tests/run-local.sh.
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
CREATE TEMP TABLE rows20 AS SELECT $j$[
  {"full_name": "  Imported   Uno ", "mobile": "+63 917 555 0001", "birth_date": "1980-02-29", "sex": "female"},
  {"full_name": "Imported Dos", "mobile": "", "birth_date": "", "sex": ""},
  {"full_name": "imported uno", "mobile": "09175550001"},
  {"full_name": "X", "mobile": "0917"},
  {"full_name": "Bad Mobile", "mobile": "12345"},
  {"full_name": "Bad Date", "birth_date": "1980-02-30"},
  {"full_name": "Future", "birth_date": "2999-01-01"},
  {"full_name": "Bad Sex", "sex": "x"}
]$j$::jsonb AS j;
GRANT SELECT ON rows20 TO anon, authenticated, service_role;

\echo ===== imports are service role only
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000b1', false);
SELECT pg_temp.expect_error($$SELECT admin_import_patients('b0000000-0000-4000-8000-00000000000b', (SELECT j FROM rows20), false)$$, 'permission denied%');
SELECT pg_temp.expect_error($$SELECT admin_import_medicines('b0000000-0000-4000-8000-00000000000b', '[]', false)$$, 'permission denied%');
RESET ROLE;

\echo ===== patients: dry run writes nothing, then import skips duplicates and reports errors
SET ROLE service_role;
CREATE TEMP TABLE dry AS SELECT admin_import_patients(:B, (SELECT j FROM rows20), true) AS r;
RESET ROLE;
SELECT pg_temp.check((r->>'inserted')::int = 2 AND (r->>'skipped')::int = 1 AND jsonb_array_length(r->'errors') = 5, 'dry run counts: ' || r::text) FROM dry;
SELECT pg_temp.check(count(*) = 0, 'dry run inserted nothing') FROM patients WHERE full_name LIKE 'Imported%';
SELECT pg_temp.check((SELECT array_agg(e->>'error' ORDER BY (e->>'row')::int) FROM dry, jsonb_array_elements(r->'errors') e)
  = ARRAY['name','mobile','birth_date','birth_date','sex'], 'error codes per row');
SET ROLE service_role;
SELECT admin_import_patients(:B, (SELECT j FROM rows20), false, 'b1000000-0000-4000-8000-0000000000b1');
CREATE TEMP TABLE again AS SELECT admin_import_patients(:B, (SELECT j FROM rows20), false) AS r;
SELECT pg_temp.expect_error($$SELECT admin_import_patients('b0000000-0000-4000-8000-00000000000b', '{}', false)$$, 'invalid_rows');
SELECT pg_temp.expect_error($$SELECT admin_import_patients('b0000000-0000-4000-8000-00000000000b', '[]', false)$$, 'invalid_rows');
SELECT pg_temp.expect_error($$SELECT admin_import_patients('ffffffff-0000-4000-8000-00000000000b', '[{"full_name":"A B"}]', false)$$, 'not_found');
RESET ROLE;
SELECT pg_temp.check(count(*) = 1 AND bool_and(full_name = 'Imported Uno' AND mobile_number = '09175550001' AND sex = 'F' AND birth_date = '1980-02-29'),
  'row normalised') FROM patients WHERE clinic_id = :B AND full_name = 'Imported Uno';
SELECT pg_temp.check(count(*) = 3, 'Uno once, Dos twice') FROM patients WHERE clinic_id = :B AND full_name LIKE 'Imported%';
SELECT pg_temp.check((r->>'inserted')::int = 1 AND (r->>'skipped')::int = 2, 'rerun skips Uno; Dos has no mobile or birth date so it is added again: ' || r::text) FROM again;
SELECT pg_temp.check(count(*) = 1, 'import audited') FROM audit_logs WHERE clinic_id = :B AND action = 'admin.patients_imported'
  AND actor_id = 'b1000000-0000-4000-8000-0000000000b1';

\echo ===== medicines need the dispensary add-on and valid rows
UPDATE clinics SET has_dispensary = false WHERE id = :B;
SET ROLE service_role;
SELECT pg_temp.expect_error($$SELECT admin_import_medicines('b0000000-0000-4000-8000-00000000000b', '[{"medicine_name":"A"}]', false)$$, 'addon_required');
RESET ROLE;
UPDATE clinics SET has_dispensary = true WHERE id = :B;
SET ROLE service_role;
CREATE TEMP TABLE med AS SELECT admin_import_medicines(:B, $j$[
  {"medicine_name": "Imported Med 500mg", "generic_name": "Generic", "lot_number": "L1", "expiry_date": "2099-12-31", "boxes": "3", "tablets_per_box": "10", "price_per_tablet": "2.50", "senior_pwd_eligible": "yes"},
  {"medicine_name": "Imported Vit", "expiry_date": "2099-01-01", "boxes": "1", "tablets_per_box": "30", "price_per_tablet": "1", "senior_pwd_eligible": "no"},
  {"medicine_name": "Expired", "expiry_date": "2000-01-01", "boxes": "1", "tablets_per_box": "1", "price_per_tablet": "1"},
  {"medicine_name": "No Boxes", "expiry_date": "2099-01-01", "boxes": "0", "tablets_per_box": "1", "price_per_tablet": "1"},
  {"medicine_name": "Bad Price", "expiry_date": "2099-01-01", "boxes": "1", "tablets_per_box": "1", "price_per_tablet": "1.234"},
  {"medicine_name": "Bad Flag", "expiry_date": "2099-01-01", "boxes": "1", "tablets_per_box": "1", "price_per_tablet": "1", "senior_pwd_eligible": "maybe"}
]$j$::jsonb, false) AS r;
RESET ROLE;
SELECT pg_temp.check((r->>'inserted')::int = 2 AND jsonb_array_length(r->'errors') = 4, 'medicine counts: ' || r::text) FROM med;
SELECT pg_temp.check(count(*) = 2, 'batches inserted') FROM dispensary_batches WHERE clinic_id = :B AND medicine_name LIKE 'Imported%';
SELECT pg_temp.check(NOT is_vat_exempt_eligible AND price_per_tablet = 1 AND boxes_in_stock = 1, 'flag no') FROM dispensary_batches WHERE medicine_name = 'Imported Vit';

\echo ===== privacy contact: owners only, stored in theme_config.privacy
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.expect_error($$SELECT set_clinic_privacy_contact('b0000000-0000-4000-8000-00000000000b','Dr DPO','dpo@clinic.ph',NULL)$$, 'forbidden');
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000b1', false);
SELECT pg_temp.expect_error($$SELECT set_clinic_privacy_contact('b0000000-0000-4000-8000-00000000000b','',NULL,'0917')$$, 'invalid_name');
SELECT pg_temp.expect_error($$SELECT set_clinic_privacy_contact('b0000000-0000-4000-8000-00000000000b','Dr DPO','not-an-email',NULL)$$, 'invalid_email');
SELECT pg_temp.expect_error($$SELECT set_clinic_privacy_contact('b0000000-0000-4000-8000-00000000000b','Dr DPO',NULL,NULL)$$, 'contact_required');
SELECT set_clinic_privacy_contact(:B, ' Dr. Data Officer ', 'DPO@Clinic.PH', NULL);
RESET ROLE;
SELECT pg_temp.check(theme_config->'privacy' = '{"dpoName":"Dr. Data Officer","dpoEmail":"dpo@clinic.ph"}'::jsonb
  AND theme_config ? 'branches', 'privacy merged into theme') FROM clinics WHERE id = :B;
\echo ===== 020 OK
