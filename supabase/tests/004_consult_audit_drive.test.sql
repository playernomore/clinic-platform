-- Sprint 4 SQL tests (consult notes, note privacy, audit RPC, exports bucket,
-- Drive tables). Run after 003 with supabase/tests/run-local.sh.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM <> expected THEN RAISE EXCEPTION 'expected % got %', expected, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', expected, sql;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

-- A secretary and a doctor for clinic B.
INSERT INTO auth.users (id, email) VALUES
  ('b1000000-0000-4000-8000-0000000000c1', 'secretary-b@demo.clinic.test'),
  ('b1000000-0000-4000-8000-0000000000d1', 'doctor-b@demo.clinic.test')
ON CONFLICT DO NOTHING;
INSERT INTO clinic_members (clinic_id, user_id, role) VALUES
  ('b0000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-0000000000c1', 'secretary'),
  ('b0000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-0000000000d1', 'doctor')
ON CONFLICT DO NOTHING;

SET ROLE authenticated;
\echo ===== doctor writes a SOAP note
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000d1', false);
SELECT pg_temp.check(record_type = 'soap_note' AND clinical_notes LIKE 'Subjective:%' AND appointment_id IS NOT NULL, 'soap saved')
FROM save_clinical_note('e3000000-0000-4000-8000-000000000004','soap_note','Consult note', E'Subjective:\ncough');
SELECT pg_temp.expect_error($$SELECT save_clinical_note('e3000000-0000-4000-8000-000000000004','lab_result','x','y')$$,'invalid_type');
SELECT pg_temp.expect_error($$SELECT save_clinical_note('e3000000-0000-4000-8000-000000000004','soap_note','x','   ')$$,'invalid_notes');
SELECT pg_temp.expect_error($$SELECT save_clinical_note('e3000000-0000-4000-8000-000000000004','soap_note','','y')$$,'invalid_title');
SELECT pg_temp.expect_error($$SELECT save_clinical_note('e3000000-0000-4000-8000-000000000001','soap_note','x','y')$$,'not_found');
\echo scheduled visit (not checked in) refused
SELECT pg_temp.expect_error($$SELECT save_clinical_note('e3000000-0000-4000-8000-0000000000ff','prescription','Rx','Paracetamol')$$,'invalid_status');
\echo note written audit row with details
SELECT pg_temp.check(count(*) = 1, 'written audit') FROM audit_logs
WHERE action = 'medical_record.written' AND details->>'record_type' = 'soap_note' AND actor_id = 'b1000000-0000-4000-8000-0000000000d1';

\echo ===== secretary cannot write or read note text, but sees files
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.expect_error($$SELECT save_clinical_note('e3000000-0000-4000-8000-000000000004','prescription','Rx','x')$$,'forbidden');
SELECT pg_temp.check(count(*) = 0, 'secretary hidden notes') FROM medical_records WHERE clinical_notes IS NOT NULL;
SELECT pg_temp.check(count(*) > 0, 'secretary sees files') FROM medical_records WHERE storage_path IS NOT NULL;
SELECT pg_temp.expect_error($$INSERT INTO medical_records (clinic_id, patient_id, record_type, title, clinical_notes) VALUES ('b0000000-0000-4000-8000-00000000000b','b2000000-0000-4000-8000-000000000001','soap_note','x','sneaky')$$,
  'new row violates row-level security policy for table "medical_records"');

\echo owner sees notes
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000b1', false);
SELECT pg_temp.check(count(*) >= 1, 'owner sees notes') FROM medical_records WHERE clinical_notes IS NOT NULL;

\echo ===== audit RPC
SELECT pg_temp.check(log_audit_event('b0000000-0000-4000-8000-00000000000b','patient.chart_viewed','patients','b2000000-0000-4000-8000-000000000001','{"via":"consult"}') IS NOT NULL, 'log ok');
SELECT pg_temp.check(actor_id = 'b1000000-0000-4000-8000-0000000000b1' AND details->>'via' = 'consult', 'actor fixed')
FROM audit_logs WHERE action = 'patient.chart_viewed' ORDER BY created_at DESC LIMIT 1;
SELECT pg_temp.expect_error($$SELECT log_audit_event('a0000000-0000-4000-8000-00000000000a','patient.chart_viewed','patients')$$,'not_found');
SELECT pg_temp.expect_error($$SELECT log_audit_event('b0000000-0000-4000-8000-00000000000b','DROP TABLE','patients')$$,'invalid_action');
SELECT pg_temp.expect_error($$SELECT log_audit_event('b0000000-0000-4000-8000-00000000000b','patient.viewed','auth.users')$$,'invalid_target');
SELECT pg_temp.expect_error($$SELECT log_audit_event('b0000000-0000-4000-8000-00000000000b','patient.viewed','patients',NULL,'[1]')$$,'invalid_details');
\echo direct inserts are no longer allowed; nobody can edit the trail
SELECT pg_temp.expect_error($$INSERT INTO audit_logs (clinic_id, actor_id, action, target_table) VALUES ('b0000000-0000-4000-8000-00000000000b','b1000000-0000-4000-8000-0000000000b1','fake.entry','patients')$$,
  'new row violates row-level security policy for table "audit_logs"');
UPDATE audit_logs SET action = 'tampered' WHERE clinic_id = 'b0000000-0000-4000-8000-00000000000b';
DELETE FROM audit_logs WHERE clinic_id = 'b0000000-0000-4000-8000-00000000000b';
SELECT pg_temp.check(count(*) = 0, 'no tampering') FROM audit_logs WHERE action = 'tampered';
SELECT pg_temp.check(count(*) > 0, 'no deletes') FROM audit_logs WHERE clinic_id = 'b0000000-0000-4000-8000-00000000000b';

\echo ===== exports bucket: clinicians only, own clinic
INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('patient-exports','b0000000-0000-4000-8000-00000000000b/aaaaaaaa-1111-4111-8111-111111111111.zip','{"size":10}');
SELECT pg_temp.expect_error($$INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('patient-exports','a0000000-0000-4000-8000-00000000000a/bbbbbbbb-1111-4111-8111-111111111111.zip','{"size":10}')$$,
  'new row violates row-level security policy for table "objects"');
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.check(count(*) = 0, 'secretary cannot see exports') FROM storage.objects WHERE bucket_id = 'patient-exports';
RESET ROLE;
SELECT pg_temp.check(storage_used_bytes = (SELECT storage_used_bytes FROM clinics WHERE id='b0000000-0000-4000-8000-00000000000b'), 'exports not counted')
FROM clinics WHERE id='b0000000-0000-4000-8000-00000000000b';

\echo ===== Drive tables are service-role only
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000b1', false);
RESET ROLE;
INSERT INTO clinic_drive_connections (clinic_id, refresh_token_enc, root_folder_id) VALUES ('b0000000-0000-4000-8000-00000000000b','v1.x.y.z','folder');
SET ROLE authenticated;
-- The migration revokes table grants; RLS with no policies hides rows even if a grant comes back.
SELECT pg_temp.check(count(*) = 0, 'owner cannot read token row') FROM clinic_drive_connections;
SELECT pg_temp.expect_error($$SELECT * FROM drive_pending_records('b0000000-0000-4000-8000-00000000000b')$$,'permission denied for function drive_pending_records');
RESET ROLE;
SELECT count(*) AS pending_b FROM drive_pending_records('b0000000-0000-4000-8000-00000000000b', 50);
INSERT INTO drive_backup_items (record_id, clinic_id, status)
SELECT id, clinic_id, 'done' FROM medical_records WHERE clinic_id = 'b0000000-0000-4000-8000-00000000000b' LIMIT 1;
SELECT count(*) AS pending_after_one_done FROM drive_pending_records('b0000000-0000-4000-8000-00000000000b', 50);
\echo ALL 004 TESTS PASSED
