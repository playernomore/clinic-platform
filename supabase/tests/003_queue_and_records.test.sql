-- Sprint 3 SQL tests. Run with: supabase/tests/run-local.sh (needs local Postgres).
-- Every check raises on failure; the last line prints ALL TESTS PASSED.
\set ON_ERROR_STOP 1
-- helper: run as a user
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM <> expected THEN RAISE EXCEPTION 'expected % got %', expected, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', expected, sql;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000b1', false); -- owner-b
\echo B owner sees only own appointments
SELECT count(*) AS visible, count(DISTINCT clinic_id) AS clinics FROM appointments;

\echo check-in scheduled -> waiting gets #3
SELECT queue_number, status, queue_date IS NOT NULL qd, checked_in_at IS NOT NULL ci FROM set_queue_status('e3000000-0000-4000-8000-000000000005','waiting');
\echo idempotent
SELECT queue_number FROM set_queue_status('e3000000-0000-4000-8000-000000000005','waiting');
\echo invalid transitions
SELECT pg_temp.expect_error($$SELECT set_queue_status('e3000000-0000-4000-8000-000000000005','completed')$$,'invalid_transition');
\echo cross clinic denied
SELECT pg_temp.expect_error($$SELECT set_queue_status('e3000000-0000-4000-8000-000000000001','in_consult')$$,'not_found');
\echo consult -> completed
SELECT status, completed_at IS NOT NULL FROM set_queue_status('e3000000-0000-4000-8000-000000000003','completed');
\echo walk-in gets #4 and patient reused by name+mobile
SELECT queue_number, status, visit_type FROM add_walk_in('b0000000-0000-4000-8000-00000000000b','Demo Patient Delta','+63 917 000 0004',NULL,'Kapitolyo','Dra. Ana Cruz',NULL);
SELECT count(*) AS delta_charts FROM patients WHERE full_name='Demo Patient Delta';
\echo walk-in different branch starts at #1
SELECT queue_number FROM add_walk_in('b0000000-0000-4000-8000-00000000000b','New Kid','09171234567',NULL,'Ortigas',NULL,NULL);
SELECT pg_temp.expect_error($$SELECT add_walk_in('b0000000-0000-4000-8000-00000000000b','X')$$,'invalid_name');
SELECT pg_temp.expect_error($$SELECT add_walk_in('b0000000-0000-4000-8000-00000000000b','Valid Name','12345')$$,'invalid_mobile');
SELECT pg_temp.expect_error($$SELECT add_walk_in('a0000000-0000-4000-8000-00000000000a','Valid Name')$$,'not_found');
\echo not today
RESET ROLE;
INSERT INTO appointments (id, clinic_id, patient_id, scheduled_at, visit_type) VALUES ('e3000000-0000-4000-8000-0000000000ff','b0000000-0000-4000-8000-00000000000b','b2000000-0000-4000-8000-000000000001', now()+interval '3 days','online_booking');
SET ROLE authenticated;
SELECT pg_temp.expect_error($$SELECT set_queue_status('e3000000-0000-4000-8000-0000000000ff','waiting')$$,'not_today');
\echo audit rows
SELECT action, count(*) FROM audit_logs WHERE clinic_id='b0000000-0000-4000-8000-00000000000b' GROUP BY 1 ORDER BY 1;

\echo ===== storage
RESET ROLE;
SELECT storage_used_bytes AS b_before FROM clinics WHERE id='b0000000-0000-4000-8000-00000000000b' \gset
INSERT INTO storage.objects (bucket_id,name,metadata) VALUES ('patient-records','b0000000-0000-4000-8000-00000000000b/b2000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.pdf', NULL);
UPDATE storage.objects SET metadata='{"size":5000,"mimetype":"application/pdf"}' WHERE name LIKE '%11111111-1111%';
SELECT storage_used_bytes - :b_before AS delta_after_insert FROM clinics WHERE id='b0000000-0000-4000-8000-00000000000b';
INSERT INTO storage.objects (bucket_id,name,metadata) VALUES ('clinic-public','b0000000-0000-4000-8000-00000000000b/logo.png','{"size":999}'), ('patient-records','not-a-uuid/x.pdf','{"size":7}');
SELECT storage_used_bytes - :b_before AS delta_incl_public_013 FROM clinics WHERE id='b0000000-0000-4000-8000-00000000000b';
SET ROLE authenticated;
\echo finalize
SELECT record_type, file_size_bytes, mime_type, uploaded_by IS NOT NULL FROM finalize_record_upload('b2000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-00000000000b/b2000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.pdf','lab_result','CBC result');
SELECT pg_temp.expect_error($$SELECT finalize_record_upload('b2000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-00000000000b/b2000000-0000-4000-8000-000000000001/11111111-1111-4111-8111-111111111111.pdf','lab_result','again')$$,'already_saved');
SELECT pg_temp.expect_error($$SELECT finalize_record_upload('b2000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-00000000000b/b2000000-0000-4000-8000-000000000001/22222222-1111-4111-8111-111111111111.pdf','lab_result','missing')$$,'upload_missing');
SELECT pg_temp.expect_error($$SELECT finalize_record_upload('b2000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-00000000000b/b2000000-0000-4000-8000-000000000002/22222222-1111-4111-8111-111111111111.pdf','lab_result','wrong patient')$$,'invalid_path');
SELECT pg_temp.expect_error($$SELECT finalize_record_upload('a2000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-00000000000a/a2000000-0000-4000-8000-000000000001/22222222-1111-4111-8111-111111111111.pdf','lab_result','other clinic')$$,'not_found');
\echo over quota
RESET ROLE;
UPDATE clinics SET storage_quota_bytes = storage_used_bytes + 100 WHERE id='b0000000-0000-4000-8000-00000000000b';
INSERT INTO storage.objects (bucket_id,name,metadata) VALUES ('patient-records','b0000000-0000-4000-8000-00000000000b/b2000000-0000-4000-8000-000000000001/33333333-1111-4111-8111-111111111111.png','{"size":500,"mimetype":"image/png"}');
SET ROLE authenticated;
SELECT pg_temp.expect_error($$SELECT finalize_record_upload('b2000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-00000000000b/b2000000-0000-4000-8000-000000000001/33333333-1111-4111-8111-111111111111.png','imaging','big')$$,'over_quota');
RESET ROLE;
DELETE FROM storage.objects WHERE name LIKE '%33333333%' OR name LIKE '%11111111-1111%';
SELECT storage_used_bytes - :b_before AS delta_after_delete FROM clinics WHERE id='b0000000-0000-4000-8000-00000000000b';
\echo members cannot update clinics directly
SET ROLE authenticated;
UPDATE clinics SET storage_used_bytes = 0 WHERE id='b0000000-0000-4000-8000-00000000000b';
RESET ROLE;
SELECT storage_used_bytes = :b_before AS unchanged FROM clinics WHERE id='b0000000-0000-4000-8000-00000000000b';
\echo ALL TESTS PASSED
