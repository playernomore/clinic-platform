-- Free trial tests. Run after 020 with supabase/tests/run-local.sh.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE expected THEN RAISE EXCEPTION 'expected % got %', expected, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', expected, sql;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;

\echo ===== trial needs an end date
SELECT pg_temp.expect_error($$INSERT INTO clinics (slug, name, status) VALUES ('trial-x', 'X', 'trial')$$, '%clinics_trial_end_check%');
SELECT pg_temp.expect_error($$INSERT INTO clinics (slug, name, status) VALUES ('trial-x', 'X', 'paused')$$, '%clinics_status_check%');

INSERT INTO clinics (id, slug, name, status, trial_ends_at) VALUES
  ('21000000-0000-4000-8000-000000000001', 'trial-live', 'Live Trial', 'trial', now() + interval '14 days'),
  ('21000000-0000-4000-8000-000000000002', 'trial-over', 'Ended Trial', 'trial', now() - interval '7 days 1 minute');

\echo ===== running trial works like a clinic
SELECT pg_temp.check(NOT clinic_trial_ended('21000000-0000-4000-8000-000000000001'), 'live trial not ended');
INSERT INTO patients (id, clinic_id, full_name) VALUES ('21000000-0000-4000-8000-0000000000a1', '21000000-0000-4000-8000-000000000001', 'Ana');
INSERT INTO appointments (clinic_id, patient_id, scheduled_at, visit_type)
  VALUES ('21000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-0000000000a1', now(), 'online_booking');

\echo ===== ended trial: reads ok, no new rows
SELECT pg_temp.check(clinic_trial_ended('21000000-0000-4000-8000-000000000002'), 'ended trial');
SELECT pg_temp.expect_error($$INSERT INTO patients (clinic_id, full_name) VALUES ('21000000-0000-4000-8000-000000000002', 'Ben')$$, 'trial_ended');
-- An ended trial's old patient (inserted before the end) can still be read and its visits moved.
UPDATE clinics SET trial_ends_at = now() + interval '1 day' WHERE id = '21000000-0000-4000-8000-000000000002';
INSERT INTO patients (id, clinic_id, full_name) VALUES ('21000000-0000-4000-8000-0000000000b1', '21000000-0000-4000-8000-000000000002', 'Ben');
INSERT INTO appointments (id, clinic_id, patient_id, scheduled_at, visit_type)
  VALUES ('21000000-0000-4000-8000-0000000000c1', '21000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-0000000000b1', now(), 'walk_in');
UPDATE clinics SET trial_ends_at = now() - interval '7 days 1 minute' WHERE id = '21000000-0000-4000-8000-000000000002';
SELECT pg_temp.expect_error($$INSERT INTO appointments (clinic_id, patient_id, scheduled_at, visit_type)
  VALUES ('21000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-0000000000b1', now(), 'walk_in')$$, 'trial_ended');
SELECT pg_temp.expect_error($$INSERT INTO medical_records (clinic_id, patient_id, record_type, title)
  VALUES ('21000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-0000000000b1', 'soap_note', 'x')$$, 'trial_ended');
UPDATE appointments SET status = 'completed' WHERE id = '21000000-0000-4000-8000-0000000000c1';
SELECT pg_temp.check((SELECT count(*) = 1 FROM patients WHERE clinic_id = '21000000-0000-4000-8000-000000000002'), 'patient still readable');

\echo ===== converting to paid unlocks
UPDATE clinics SET status = 'active', trial_ends_at = NULL WHERE id = '21000000-0000-4000-8000-000000000002';
SELECT pg_temp.check(NOT clinic_trial_ended('21000000-0000-4000-8000-000000000002'), 'converted');
INSERT INTO patients (clinic_id, full_name) VALUES ('21000000-0000-4000-8000-000000000002', 'Cara');

\echo ===== public lookup returns the end date
SET ROLE anon;
SELECT pg_temp.check((SELECT status = 'trial' AND trial_ends_at > now() FROM get_public_clinic('trial-live')), 'public trial fields');
RESET ROLE;

\echo ===== trial leads
INSERT INTO sales_leads (name, clinic_name, source) VALUES ('Trial Owner', 'Live Trial', 'trial');
SELECT pg_temp.expect_error($$INSERT INTO sales_leads (name, clinic_name, source) VALUES ('xx', 'yy', 'ads')$$, '%sales_leads_source_check%');

DELETE FROM sales_leads WHERE source = 'trial';
DELETE FROM clinics WHERE id IN ('21000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000002');
\echo ===== 021 OK
