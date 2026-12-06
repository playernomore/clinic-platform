-- Booking confirmation log tests. Run after 004 with supabase/tests/run-local.sh.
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

-- An online booking for clinic B with a known reference.
INSERT INTO patients (id, clinic_id, full_name, mobile_number)
VALUES ('e5000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'Notify Test', '09171234567')
ON CONFLICT DO NOTHING;
INSERT INTO appointments (id, clinic_id, patient_id, scheduled_at, visit_type, booking_ref)
VALUES ('e5000000-0000-4000-8000-0000000000a1', 'b0000000-0000-4000-8000-00000000000b',
        'e5000000-0000-4000-8000-000000000001', now() + interval '1 day', 'online_booking', 'BK-NTF001')
ON CONFLICT DO NOTHING;

\echo ===== anon and staff cannot call the logger
SET ROLE anon;
SELECT pg_temp.expect_error($$SELECT record_booking_notification('b0000000-0000-4000-8000-00000000000b','BK-NTF001','sms','sent','semaphore')$$, 'permission denied%');
SELECT pg_temp.expect_error($$SELECT * FROM booking_notifications$$, 'permission denied%');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.expect_error($$SELECT record_booking_notification('b0000000-0000-4000-8000-00000000000b','BK-NTF001','sms','sent','semaphore')$$, 'permission denied%');
RESET ROLE;

\echo ===== add-on flag: clinic B email-only by default, badge follows email
SELECT pg_temp.check(NOT sms_addon_enabled, 'B has no SMS add-on') FROM clinics WHERE slug = 'demo-tier-b';
SELECT pg_temp.check(sms_addon_enabled, 'C has SMS add-on') FROM clinics WHERE slug = 'demo-tier-c';
UPDATE clinics SET sms_addon_enabled = true WHERE slug = 'demo-tier-b';

\echo ===== service role logs SMS + email
SET ROLE service_role;
SELECT record_booking_notification('b0000000-0000-4000-8000-00000000000b','BK-NTF001','sms','sent','semaphore','12345');
SELECT record_booking_notification('b0000000-0000-4000-8000-00000000000b','BK-NTF001','email','failed','resend',NULL,'http_422');
SELECT pg_temp.expect_error($$SELECT record_booking_notification('b0000000-0000-4000-8000-00000000000b','BK-NOPE','sms','sent','semaphore')$$, 'not_found');
SELECT pg_temp.expect_error($$SELECT record_booking_notification('a0000000-0000-4000-8000-00000000000a','BK-NTF001','sms','sent','semaphore')$$, 'not_found');
SELECT pg_temp.expect_error($$SELECT record_booking_notification('b0000000-0000-4000-8000-00000000000b','BK-NTF001','sms','sent','semaphore',NULL,'Bad Error 0917')$$, '%booking_notifications_error_code_check%');
RESET ROLE;
SELECT pg_temp.check(confirmation_status = 'sent', 'sms status on appointment (add-on on)')
FROM appointments WHERE id = 'e5000000-0000-4000-8000-0000000000a1';
UPDATE clinics SET sms_addon_enabled = false WHERE slug = 'demo-tier-b';
SET ROLE service_role;
SELECT record_booking_notification('b0000000-0000-4000-8000-00000000000b','BK-NTF001','sms','failed','semaphore',NULL,'http_500');
RESET ROLE;
SELECT pg_temp.check(confirmation_status = 'sent', 'without add-on, sms row does not move badge')
FROM appointments WHERE id = 'e5000000-0000-4000-8000-0000000000a1';
SET ROLE service_role;
SELECT record_booking_notification('b0000000-0000-4000-8000-00000000000b','BK-NTF001','email','failed','resend',NULL,'http_500');
RESET ROLE;
SELECT pg_temp.check(confirmation_status = 'failed', 'without add-on, badge follows email')
FROM appointments WHERE id = 'e5000000-0000-4000-8000-0000000000a1';
SELECT pg_temp.check(count(*) = 4, 'four log rows') FROM booking_notifications
WHERE appointment_id = 'e5000000-0000-4000-8000-0000000000a1';

\echo ===== staff read own clinic log only
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.check(count(*) = 4, 'clinic B secretary sees log') FROM booking_notifications;
SELECT set_config('request.jwt.claim.sub', (SELECT user_id::text FROM clinic_members WHERE clinic_id = 'a0000000-0000-4000-8000-00000000000a' AND role = 'owner' AND user_id NOT IN (SELECT user_id FROM clinic_members WHERE clinic_id = 'b0000000-0000-4000-8000-00000000000b') LIMIT 1), false);
SELECT pg_temp.check(count(*) = 0, 'clinic A owner sees nothing') FROM booking_notifications;
RESET ROLE;
\echo ===== 006 OK
