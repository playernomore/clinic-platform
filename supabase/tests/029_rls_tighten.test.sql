-- 029 SQL tests: only owners delete patients/appointments; deletes are audited.
-- Run after 004's test (uses its secretary and doctor) with run-local.sh.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

RESET ROLE;
INSERT INTO patients (id, clinic_id, full_name) VALUES
  ('29000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'Test Delete One'),
  ('29000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-00000000000b', 'Test Delete Two'),
  ('29000000-0000-4000-8000-0000000000a1', 'a0000000-0000-4000-8000-00000000000a', 'Other Clinic')
ON CONFLICT DO NOTHING;
INSERT INTO appointments (id, clinic_id, patient_id, scheduled_at, visit_type) VALUES
  ('29000000-0000-4000-8000-000000000101', 'b0000000-0000-4000-8000-00000000000b', '29000000-0000-4000-8000-000000000001', now() + interval '1 day', 'walk_in'),
  ('29000000-0000-4000-8000-000000000102', 'b0000000-0000-4000-8000-00000000000b', '29000000-0000-4000-8000-000000000002', now() + interval '1 day', 'walk_in')
ON CONFLICT DO NOTHING;

SET ROLE authenticated;
\echo ===== secretary and doctor cannot delete
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000c1', false);
DELETE FROM patients WHERE id = '29000000-0000-4000-8000-000000000001';
DELETE FROM appointments WHERE id = '29000000-0000-4000-8000-000000000101';
SELECT pg_temp.check(count(*) = 1, 'secretary still reads patient') FROM patients WHERE id = '29000000-0000-4000-8000-000000000001';
SELECT pg_temp.check(count(*) = 1, 'secretary still reads appointment') FROM appointments WHERE id = '29000000-0000-4000-8000-000000000101';
\echo secretary can still edit
UPDATE patients SET mobile_number = '09170000000' WHERE id = '29000000-0000-4000-8000-000000000001';
SELECT pg_temp.check(mobile_number = '09170000000', 'secretary edits patient') FROM patients WHERE id = '29000000-0000-4000-8000-000000000001';

SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000d1', false);
DELETE FROM patients WHERE id = '29000000-0000-4000-8000-000000000001';
SELECT pg_temp.check(count(*) = 1, 'doctor cannot delete patient') FROM patients WHERE id = '29000000-0000-4000-8000-000000000001';

\echo ===== owner deletes; audited once; other clinics untouched
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000b1', false);
DELETE FROM patients WHERE id = '29000000-0000-4000-8000-0000000000a1';
DELETE FROM appointments WHERE id = '29000000-0000-4000-8000-000000000102';
DELETE FROM patients WHERE id = '29000000-0000-4000-8000-000000000001';
SELECT pg_temp.check(count(*) = 0, 'owner deleted patient') FROM patients WHERE id = '29000000-0000-4000-8000-000000000001';
SELECT pg_temp.check(count(*) = 0, 'owner deleted appointment') FROM appointments WHERE id = '29000000-0000-4000-8000-000000000102';

RESET ROLE;
SELECT pg_temp.check(count(*) = 1, 'other clinic patient kept') FROM patients WHERE id = '29000000-0000-4000-8000-0000000000a1';
SELECT pg_temp.check(count(*) = 1 AND bool_and(actor_id = 'b1000000-0000-4000-8000-0000000000b1'), 'patient delete audited')
FROM audit_logs WHERE action = 'patient.deleted' AND target_id = '29000000-0000-4000-8000-000000000001';
SELECT pg_temp.check(count(*) = 1, 'appointment delete audited')
FROM audit_logs WHERE action = 'appointment.deleted' AND target_id = '29000000-0000-4000-8000-000000000102';
SELECT pg_temp.check(count(*) = 0, 'cascaded appointment not logged separately')
FROM audit_logs WHERE action = 'appointment.deleted' AND target_id = '29000000-0000-4000-8000-000000000101';
SELECT pg_temp.check(count(*) = 0, 'no audit row for refused deletes')
FROM audit_logs WHERE action = 'patient.deleted' AND target_id = '29000000-0000-4000-8000-0000000000a1';
DELETE FROM patients WHERE id = '29000000-0000-4000-8000-000000000002';

\echo ===== 029 OK
