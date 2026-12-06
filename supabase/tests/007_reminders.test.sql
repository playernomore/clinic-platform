-- Reminder tests. Run after 006 with supabase/tests/run-local.sh.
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

-- Tomorrow (Manila) bookings: B with email, B without email, C (SMS add-on) without email,
-- B cancelled, B the day after tomorrow.
INSERT INTO patients (id, clinic_id, full_name, mobile_number) VALUES
  ('e7000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'Rem B', '09170000001'),
  ('e7000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-00000000000c', 'Rem C', '09170000002')
ON CONFLICT DO NOTHING;
WITH t AS (SELECT ((now() AT TIME ZONE 'Asia/Manila')::date + 1) AS d)
INSERT INTO appointments (id, clinic_id, patient_id, scheduled_at, visit_type, status, booking_ref)
SELECT v.id::uuid, v.clinic::uuid, v.patient::uuid, ((t.d + v.plus)::timestamp + time '09:00') AT TIME ZONE 'Asia/Manila', 'online_booking', v.status, v.ref
FROM t, (VALUES
  ('e7000000-0000-4000-8000-0000000000a1','b0000000-0000-4000-8000-00000000000b','e7000000-0000-4000-8000-000000000001',0,'scheduled','BK-REM001'),
  ('e7000000-0000-4000-8000-0000000000a2','b0000000-0000-4000-8000-00000000000b','e7000000-0000-4000-8000-000000000001',0,'scheduled','BK-REM002'),
  ('e7000000-0000-4000-8000-0000000000a3','c0000000-0000-4000-8000-00000000000c','e7000000-0000-4000-8000-000000000002',0,'scheduled','BK-REM003'),
  ('e7000000-0000-4000-8000-0000000000a4','b0000000-0000-4000-8000-00000000000b','e7000000-0000-4000-8000-000000000001',0,'cancelled','BK-REM004'),
  ('e7000000-0000-4000-8000-0000000000a5','b0000000-0000-4000-8000-00000000000b','e7000000-0000-4000-8000-000000000001',1,'scheduled','BK-REM005')
) AS v(id, clinic, patient, plus, status, ref)
ON CONFLICT DO NOTHING;

\echo ===== only the service role can attach email / claim
SET ROLE anon;
SELECT pg_temp.expect_error($$SELECT set_booking_email('b0000000-0000-4000-8000-00000000000b','BK-REM001','a@b.co')$$, 'permission denied%');
SELECT pg_temp.expect_error($$SELECT * FROM claim_due_reminders(current_date + 1)$$, 'permission denied%');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.expect_error($$SELECT * FROM due_reminder_rows(current_date + 1)$$, 'permission denied%');
RESET ROLE;

SET ROLE service_role;
SELECT set_booking_email('b0000000-0000-4000-8000-00000000000b','BK-REM001',' Juan@Example.com ');
SELECT set_booking_email('b0000000-0000-4000-8000-00000000000b','BK-REM004','x@example.com');
SELECT pg_temp.expect_error($$SELECT set_booking_email('a0000000-0000-4000-8000-00000000000a','BK-REM001','a@b.co')$$, 'not_found');
SELECT pg_temp.expect_error($$SELECT set_booking_email('b0000000-0000-4000-8000-00000000000b','BK-REM002','not an email')$$, '%reminder_email_check%');
RESET ROLE;
SELECT pg_temp.check(reminder_email = 'juan@example.com', 'email normalised') FROM appointments WHERE booking_ref = 'BK-REM001';

\echo ===== preview does not claim; claim is once-only
SET ROLE service_role;
CREATE TEMP TABLE d AS SELECT (now() AT TIME ZONE 'Asia/Manila')::date + 1 AS day;
SELECT pg_temp.check(count(*) = 2, 'due: B with email + C add-on')
FROM d, due_reminder_rows(d.day) r WHERE r.booking_ref LIKE 'BK-REM%';
SELECT pg_temp.check(count(*) = 1, 'preview filtered by clinic')
FROM d, due_reminder_rows(d.day, 'c0000000-0000-4000-8000-00000000000c') r WHERE r.booking_ref LIKE 'BK-REM%';
CREATE TEMP TABLE claimed AS SELECT r.* FROM d, claim_due_reminders(d.day) r;
SELECT pg_temp.check((SELECT count(*) FROM claimed WHERE booking_ref IN ('BK-REM001','BK-REM003')) = 2, 'claimed both');
SELECT pg_temp.check((SELECT count(*) FROM claimed WHERE booking_ref IN ('BK-REM002','BK-REM004','BK-REM005')) = 0, 'skipped others');
SELECT pg_temp.check(count(*) = 0, 'second claim empty') FROM d, claim_due_reminders(d.day) r WHERE r.booking_ref LIKE 'BK-REM%';
SELECT record_booking_notification('b0000000-0000-4000-8000-00000000000b','BK-REM001','email','sent','resend','x',NULL,'reminder');
RESET ROLE;
SELECT pg_temp.check(reminder_sent_at IS NOT NULL AND confirmation_status IS NULL, 'reminder does not touch badge')
FROM appointments WHERE booking_ref = 'BK-REM001';
SELECT pg_temp.check(count(*) = 1, 'reminder log row') FROM booking_notifications WHERE kind = 'reminder';

\echo ===== suspended clinics get no reminders
UPDATE clinics SET status = 'suspended' WHERE id = 'c0000000-0000-4000-8000-00000000000c';
UPDATE appointments SET reminder_sent_at = NULL WHERE booking_ref = 'BK-REM003';
SET ROLE service_role;
SELECT pg_temp.check(count(*) = 0, 'suspended skipped') FROM d, due_reminder_rows(d.day) r WHERE r.booking_ref = 'BK-REM003';
RESET ROLE;
UPDATE clinics SET status = 'active' WHERE id = 'c0000000-0000-4000-8000-00000000000c';
\echo ===== 007 OK
