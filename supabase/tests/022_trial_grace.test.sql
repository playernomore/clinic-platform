-- Trial grace tests. Run after 022 with supabase/tests/run-local.sh.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE expected THEN RAISE EXCEPTION 'expected % got %', expected, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', expected, sql;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;


INSERT INTO clinics (id, slug, name, status, trial_ends_at) VALUES
  ('22000000-0000-4000-8000-000000000001', 'grace-x', 'Grace Clinic', 'trial', now() - interval '3 days'),
  ('22000000-0000-4000-8000-000000000002', 'locked-x', 'Locked Clinic', 'trial', now() - interval '7 days 1 minute');

\echo ===== grace: trial over, clinic still works
SELECT pg_temp.check(NOT clinic_trial_ended('22000000-0000-4000-8000-000000000001'), 'grace is not ended');
INSERT INTO patients (clinic_id, full_name) VALUES ('22000000-0000-4000-8000-000000000001', 'Dina');

\echo ===== after 7 days of grace: locked
SELECT pg_temp.check(clinic_trial_ended('22000000-0000-4000-8000-000000000002'), 'locked after grace');
SELECT pg_temp.expect_error($$INSERT INTO patients (clinic_id, full_name) VALUES ('22000000-0000-4000-8000-000000000002', 'Eli')$$, 'trial_ended');

DELETE FROM clinics WHERE id IN ('22000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000002');
\echo ===== 022 OK
