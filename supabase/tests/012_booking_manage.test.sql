-- Patient cancel / reschedule tests. Run after 010 with supabase/tests/run-local.sh.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE expected THEN RAISE EXCEPTION 'expected % got %', expected, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', expected, sql;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.at(d int, hhmm text) RETURNS timestamptz LANGUAGE sql AS $$
  SELECT ((((now() AT TIME ZONE 'Asia/Manila')::date + d)::text || ' ' || hhmm)::timestamp AT TIME ZONE 'Asia/Manila');
$$;
CREATE OR REPLACE FUNCTION pg_temp.book(d int, hhmm text, name text, mobile text, doctor text DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT book_public_appointment('a0000000-0000-4000-8000-00000000000a', name, mobile, pg_temp.at(d, hhmm),
    true, NULL, NULL, doctor, NULL);
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

CREATE TEMP TABLE saved_theme_012 AS SELECT theme_config FROM clinics WHERE slug = 'demo-tier-a';
UPDATE clinics SET theme_config = (theme_config - 'maxDailyPerBranch' - 'maxDailyPerDoctor' - 'slotCapacity' - 'patientChanges' - 'manageCutoffHours')
  || '{"doctors":[{"id":"m1","name":"Dr Em One","branches":[]}],"branches":[]}'::jsonb
WHERE slug = 'demo-tier-a';
CREATE TEMP TABLE codes (label text PRIMARY KEY, ref text, code text);
GRANT ALL ON codes TO anon, authenticated, service_role;

\echo ===== no direct access to tokens
SET ROLE anon;
SELECT pg_temp.expect_error($$SELECT count(*) FROM booking_manage_tokens$$, 'permission denied%');
SELECT pg_temp.expect_error($$SELECT manage_verify('x', '1234')$$, 'permission denied%');
SELECT pg_temp.expect_error($$SELECT issue_reminder_manage_token(gen_random_uuid())$$, 'permission denied%');
RESET ROLE;

\echo ===== issue: once, matching mobile, fresh bookings only
SET ROLE anon;
INSERT INTO codes VALUES ('one', pg_temp.book(5, '09:00', 'Manage One', '09171230001', 'Dr Em One'), NULL);
SELECT pg_temp.expect_error($$SELECT issue_manage_token('a0000000-0000-4000-8000-00000000000a', (SELECT ref FROM codes WHERE label='one'), '09179999999')$$, 'not_found');
UPDATE codes SET code = issue_manage_token('a0000000-0000-4000-8000-00000000000a', ref, '+63 917 123 0001') WHERE label = 'one';
SELECT pg_temp.check((SELECT code ~ '^[A-Za-z0-9]{16}$' FROM codes WHERE label = 'one'), 'code shape');
SELECT pg_temp.expect_error($$SELECT issue_manage_token('a0000000-0000-4000-8000-00000000000a', (SELECT ref FROM codes WHERE label='one'), '09171230001')$$, 'not_found');
RESET ROLE;
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM booking_manage_tokens t JOIN codes c ON t.code_hash = c.code), 'only hash stored');
-- an old booking cannot get a code
INSERT INTO codes VALUES ('old', pg_temp.book(5, '09:30', 'Manage Old', '09171230002', 'Dr Em One'), NULL);
UPDATE appointments SET created_at = now() - interval '20 minutes' WHERE booking_ref = (SELECT ref FROM codes WHERE label = 'old');
SET ROLE anon;
SELECT pg_temp.expect_error($$SELECT issue_manage_token('a0000000-0000-4000-8000-00000000000a', (SELECT ref FROM codes WHERE label='old'), '09171230002')$$, 'not_found');
RESET ROLE;

\echo ===== view: no name, right digits only, lockout after 5
SET ROLE anon;
SELECT pg_temp.check((SELECT get_managed_booking(code, '0001') ->> 'requested_doctor' = 'Dr Em One' FROM codes WHERE label='one'), 'view ok');
SELECT pg_temp.check((SELECT NOT (get_managed_booking(code, '0001')::text ILIKE '%Manage One%') FROM codes WHERE label='one'), 'no patient name');
SELECT pg_temp.check((SELECT get_managed_booking(code, '0001') ->> 'block_reason' IS NULL FROM codes WHERE label='one'), 'can change');
SELECT pg_temp.check(get_managed_booking('AAAAAAAAAAAAAAAA', '0001') ->> 'error' = 'not_found', 'unknown code');
SELECT pg_temp.check((SELECT get_managed_booking(code, '9999') ->> 'error' = 'wrong_digits' FROM codes WHERE label='one'), 'wrong 1');
SELECT pg_temp.check((SELECT (get_managed_booking(code, '9999') ->> 'attempts_left')::int = 3 FROM codes WHERE label='one'), 'wrong 2');
SELECT get_managed_booking(code, '9999') FROM codes WHERE label='one';
SELECT get_managed_booking(code, '9999') FROM codes WHERE label='one';
SELECT pg_temp.check((SELECT get_managed_booking(code, '9999') ->> 'error' = 'locked' FROM codes WHERE label='one'), 'locked on 5th');
SELECT pg_temp.check((SELECT get_managed_booking(code, '0001') ->> 'error' = 'locked' FROM codes WHERE label='one'), 'locked even with right digits');
RESET ROLE;
UPDATE booking_manage_tokens SET locked_until = now() - interval '1 minute';
SET ROLE anon;
SELECT pg_temp.check((SELECT get_managed_booking(code, '0001') ->> 'status' = 'scheduled' FROM codes WHERE label='one'), 'unlocked after 30 min');

\echo ===== reschedule: limits, same doctor, max 2
-- Dr Em One is taken at day 6 09:00 by someone else
SELECT pg_temp.book(6, '09:00', 'Other Patient', '09171230009', 'Dr Em One');
SELECT pg_temp.check((SELECT reschedule_booking_by_patient(code, '0001', pg_temp.at(6, '09:00')) ->> 'error' = 'slot_taken' FROM codes WHERE label='one'), 'slot taken');
SELECT pg_temp.check((SELECT reschedule_booking_by_patient(code, '0001', pg_temp.at(6, '09:07')) ->> 'error' = 'invalid_slot' FROM codes WHERE label='one'), 'bad boundary');
SELECT pg_temp.check((SELECT reschedule_booking_by_patient(code, '0001', pg_temp.at(5, '09:00')) ->> 'error' = 'invalid_slot' FROM codes WHERE label='one'), 'same slot');
SELECT pg_temp.check((SELECT reschedule_booking_by_patient(code, '0001', pg_temp.at(6, '10:00')) ->> 'ok' = 'true' FROM codes WHERE label='one'), 'move 1');
RESET ROLE;
-- daily cap counts others but not the moving booking itself
UPDATE clinics SET theme_config = theme_config || '{"maxDailyPerDoctor": 2}' WHERE slug = 'demo-tier-a';
SET ROLE anon;
SELECT pg_temp.check((SELECT reschedule_booking_by_patient(code, '0001', pg_temp.at(6, '11:00')) ->> 'ok' = 'true' FROM codes WHERE label='one'), 'move 2 within same day under cap');
SELECT pg_temp.check((SELECT get_managed_booking(code, '0001') ->> 'reschedules_left' = '0' FROM codes WHERE label='one'), '0 left');
SELECT pg_temp.check((SELECT reschedule_booking_by_patient(code, '0001', pg_temp.at(7, '11:00')) ->> 'reason' = 'reschedule_limit' FROM codes WHERE label='one'), 'limit 2');
RESET ROLE;
SELECT pg_temp.check((SELECT patient_reschedule_count = 2 AND reminder_sent_at IS NULL AND scheduled_at = pg_temp.at(6, '11:00')
  FROM appointments WHERE booking_ref = (SELECT ref FROM codes WHERE label='one')), 'row moved');
SELECT pg_temp.check((SELECT count(*) = 2 FROM audit_logs WHERE action = 'public_booking.rescheduled_by_patient'), 'reschedule audited');
UPDATE clinics SET theme_config = theme_config - 'maxDailyPerDoctor' WHERE slug = 'demo-tier-a';

\echo ===== day cap blocks moving onto a full day
SET ROLE anon;
INSERT INTO codes VALUES ('two', pg_temp.book(3, '09:00', 'Manage Two', '09171230003', 'Dr Em One'), NULL);
UPDATE codes SET code = issue_manage_token('a0000000-0000-4000-8000-00000000000a', ref, '09171230003') WHERE label = 'two';
RESET ROLE;
UPDATE clinics SET theme_config = theme_config || '{"maxDailyPerDoctor": 2}' WHERE slug = 'demo-tier-a';
SET ROLE anon;
SELECT pg_temp.check((SELECT reschedule_booking_by_patient(code, '0003', pg_temp.at(6, '14:00')) ->> 'error' = 'day_full' FROM codes WHERE label='two'), 'day full');
RESET ROLE;
UPDATE clinics SET theme_config = theme_config - 'maxDailyPerDoctor' WHERE slug = 'demo-tier-a';

\echo ===== cut-off, off switch, cancel
UPDATE clinics SET theme_config = theme_config || '{"manageCutoffHours": 200}' WHERE slug = 'demo-tier-a'; -- invalid -> default 2
SET ROLE anon;
SELECT pg_temp.check((SELECT (get_managed_booking(code, '0003') ->> 'cutoff_hours')::int = 2 FROM codes WHERE label='two'), 'bad cutoff falls back');
RESET ROLE;
UPDATE clinics SET theme_config = theme_config || '{"manageCutoffHours": 168}' WHERE slug = 'demo-tier-a';
SET ROLE anon;
SELECT pg_temp.check((SELECT get_managed_booking(code, '0003') ->> 'block_reason' = 'cutoff' FROM codes WHERE label='two'), 'cutoff');
SELECT pg_temp.check((SELECT cancel_booking_by_patient(code, '0003', 'x') ->> 'reason' = 'cutoff' FROM codes WHERE label='two'), 'cancel blocked by cutoff');
RESET ROLE;
UPDATE clinics SET theme_config = theme_config || '{"manageCutoffHours": 2, "patientChanges": false}' WHERE slug = 'demo-tier-a';
SET ROLE anon;
SELECT pg_temp.check((SELECT get_managed_booking(code, '0003') ->> 'block_reason' = 'disabled' FROM codes WHERE label='two'), 'disabled');
RESET ROLE;
UPDATE clinics SET theme_config = theme_config - 'patientChanges' WHERE slug = 'demo-tier-a';
SET ROLE anon;
SELECT pg_temp.check((SELECT cancel_booking_by_patient(code, '0003', '  Feeling   better  ') ->> 'ok' = 'true' FROM codes WHERE label='two'), 'cancel');
SELECT pg_temp.check((SELECT get_managed_booking(code, '0003') ->> 'block_reason' = 'cancelled' FROM codes WHERE label='two'), 'shows cancelled');
SELECT pg_temp.check((SELECT cancel_booking_by_patient(code, '0003', NULL) ->> 'reason' = 'cancelled' FROM codes WHERE label='two'), 'cancel twice');
-- the freed place can be booked again at once
SELECT pg_temp.book(3, '09:00', 'Next Patient', '09171230004', 'Dr Em One');
RESET ROLE;
SELECT pg_temp.check((SELECT status = 'cancelled' AND patient_cancel_reason = 'Feeling better' AND patient_cancelled_at IS NOT NULL
  FROM appointments WHERE booking_ref = (SELECT ref FROM codes WHERE label='two')), 'cancel row');
SELECT pg_temp.check((SELECT count(*) = 1 FROM audit_logs WHERE action = 'public_booking.cancelled_by_patient'), 'cancel audited');

\echo ===== reminder codes (service role) and suspended clinics
INSERT INTO codes SELECT 'rem', id::text, NULL FROM appointments WHERE booking_ref = (SELECT ref FROM codes WHERE label='one');
SET ROLE service_role;
UPDATE codes SET code = issue_reminder_manage_token(ref::uuid) WHERE label = 'rem';
RESET ROLE;
UPDATE clinics SET status = 'suspended' WHERE slug = 'demo-tier-a';
SET ROLE anon;
SELECT pg_temp.check((SELECT get_managed_booking(code, '0001') ->> 'block_reason' = 'clinic_unavailable' FROM codes WHERE label='rem'), 'suspended');
RESET ROLE;
UPDATE clinics SET status = 'active' WHERE slug = 'demo-tier-a';

UPDATE clinics SET theme_config = (SELECT theme_config FROM saved_theme_012) WHERE slug = 'demo-tier-a';
\echo ===== 012 booking manage: OK
