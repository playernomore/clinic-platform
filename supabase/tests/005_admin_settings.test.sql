-- Sprint 5 SQL tests (platform admins, clinic status, site editing, roster,
-- last-owner guard). Run after 004 with supabase/tests/run-local.sh.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM <> expected THEN RAISE EXCEPTION 'expected % got %', expected, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', expected, sql;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated, anon;
-- run-local.sh grants ALL on tables; restore the REVOKE this migration relies on.
REVOKE ALL ON public.platform_admins FROM anon, authenticated;

SET ROLE authenticated;
\echo ===== platform admin flag
SELECT set_config('request.jwt.claim.sub','d1000000-0000-4000-8000-0000000000d1', false);
SELECT pg_temp.check(is_platform_admin(), 'sales is admin');
SELECT set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-0000000000a1', false);
SELECT pg_temp.check(NOT is_platform_admin(), 'owner-a is not admin');
SELECT pg_temp.expect_error($$SELECT * FROM platform_admins$$, 'permission denied for table platform_admins');

\echo ===== owners still cannot change plan or quota
UPDATE clinics SET plan_tier = 'C', max_doctors = 999 WHERE id = 'a0000000-0000-4000-8000-00000000000a';
SELECT pg_temp.check(plan_tier = 'A' AND max_doctors = 1, 'plan unchanged') FROM clinics WHERE id = 'a0000000-0000-4000-8000-00000000000a';

\echo ===== update_clinic_site
SELECT pg_temp.check(update_clinic_site('a0000000-0000-4000-8000-00000000000a',
  theme_config || '{"tagline":"Updated by owner"}'::jsonb)->>'tagline' = 'Updated by owner', 'site saved')
FROM clinics WHERE id = 'a0000000-0000-4000-8000-00000000000a';
SELECT pg_temp.check(count(*) = 1, 'site audit row') FROM audit_logs WHERE action = 'clinic.site_updated' AND clinic_id = 'a0000000-0000-4000-8000-00000000000a';
SELECT pg_temp.expect_error($$SELECT update_clinic_site('a0000000-0000-4000-8000-00000000000a','{"branches":[{"name":"x"},{"name":"y"}]}')$$, 'branch_limit');
SELECT pg_temp.expect_error($$SELECT update_clinic_site('a0000000-0000-4000-8000-00000000000a','{"doctors":[{"name":"x"},{"name":"y"}]}')$$, 'doctor_limit');
SELECT pg_temp.expect_error($$SELECT update_clinic_site('a0000000-0000-4000-8000-00000000000a','[]')$$, 'invalid_theme');
SELECT pg_temp.expect_error($$SELECT update_clinic_site('b0000000-0000-4000-8000-00000000000b','{}')$$, 'forbidden');

\echo ===== roster
SELECT pg_temp.check(count(*) >= 2 AND bool_or(email = 'owner-a@demo.clinic.test'), 'roster with emails')
FROM get_clinic_members('a0000000-0000-4000-8000-00000000000a');
SELECT pg_temp.expect_error($$SELECT * FROM get_clinic_members('b0000000-0000-4000-8000-00000000000b')$$, 'forbidden');

\echo ===== last owner guard
RESET ROLE;
INSERT INTO auth.users (id, email) VALUES ('e1000000-0000-4000-8000-0000000000e1', 'solo-owner@demo.clinic.test') ON CONFLICT DO NOTHING;
INSERT INTO clinics (id, slug, name) VALUES ('e0000000-0000-4000-8000-00000000000e', 'guard-test', 'Guard Test') ON CONFLICT DO NOTHING;
INSERT INTO clinic_members (clinic_id, user_id, role) VALUES ('e0000000-0000-4000-8000-00000000000e', 'e1000000-0000-4000-8000-0000000000e1', 'owner') ON CONFLICT DO NOTHING;
SELECT pg_temp.expect_error($$UPDATE clinic_members SET is_active = false WHERE clinic_id = 'e0000000-0000-4000-8000-00000000000e'$$, 'last_owner');
SELECT pg_temp.expect_error($$UPDATE clinic_members SET role = 'doctor' WHERE clinic_id = 'e0000000-0000-4000-8000-00000000000e'$$, 'last_owner');
SELECT pg_temp.expect_error($$DELETE FROM clinic_members WHERE clinic_id = 'e0000000-0000-4000-8000-00000000000e'$$, 'last_owner');
DELETE FROM clinics WHERE id = 'e0000000-0000-4000-8000-00000000000e';
SELECT pg_temp.check(count(*) = 0, 'clinic delete cascades') FROM clinic_members WHERE clinic_id = 'e0000000-0000-4000-8000-00000000000e';

\echo ===== suspension
UPDATE clinics SET status = 'suspended' WHERE id = 'a0000000-0000-4000-8000-00000000000a';
SET ROLE anon;
SELECT pg_temp.check(status = 'suspended', 'public lookup shows status') FROM get_public_clinic('demo-tier-a');
RESET ROLE;
SELECT pg_temp.expect_error($$INSERT INTO appointments (clinic_id, patient_id, scheduled_at, visit_type)
  VALUES ('a0000000-0000-4000-8000-00000000000a','a2000000-0000-4000-8000-000000000001', now() + interval '1 day', 'online_booking')$$, 'clinic_suspended');
INSERT INTO appointments (clinic_id, patient_id, scheduled_at, visit_type)
  VALUES ('a0000000-0000-4000-8000-00000000000a','a2000000-0000-4000-8000-000000000001', now(), 'walk_in');
UPDATE clinics SET status = 'active' WHERE id = 'a0000000-0000-4000-8000-00000000000a';
SELECT pg_temp.expect_error($$UPDATE clinics SET status = 'paused' WHERE id = 'a0000000-0000-4000-8000-00000000000a'$$,
  'new row for relation "clinics" violates check constraint "clinics_status_check"');

\echo ===== 005 OK
