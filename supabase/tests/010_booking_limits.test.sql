-- Booking limits tests. Run after 009 with supabase/tests/run-local.sh.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE expected THEN RAISE EXCEPTION 'expected % got %', expected, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', expected, sql;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
-- Book as the public site would: slot = day D (Manila) at hh:mm.
CREATE OR REPLACE FUNCTION pg_temp.book(d int, hhmm text, name text, mobile text, doctor text DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT book_public_appointment('a0000000-0000-4000-8000-00000000000a', name, mobile,
    ((((now() AT TIME ZONE 'Asia/Manila')::date + d)::text || ' ' || hhmm)::timestamp AT TIME ZONE 'Asia/Manila'),
    true, NULL, NULL, doctor, NULL);
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

\echo ===== theme_int
SELECT pg_temp.check(theme_int('3', 1) = 3 AND theme_int('"3"', 1) = 1 AND theme_int('2.5', 1) = 1 AND theme_int('0', 7) = 7 AND theme_int(NULL, NULL) IS NULL, 'theme_int');

CREATE TEMP TABLE saved_theme AS SELECT theme_config FROM clinics WHERE slug = 'demo-tier-a';
UPDATE clinics SET theme_config = (theme_config - 'maxDailyPerBranch' - 'maxDailyPerDoctor' - 'slotCapacity')
  || '{"doctors":[{"id":"t1","name":"Dr Tee One","branches":[]},{"id":"t2","name":"Dr Tee Two","branches":[]}],"branches":[]}'::jsonb
WHERE slug = 'demo-tier-a';

\echo ===== default: one patient per doctor per slot (unchanged behaviour)
SET ROLE anon;
SELECT pg_temp.book(3, '09:00', 'Lim One', '09170000101', 'Dr Tee One');
SELECT pg_temp.expect_error($$SELECT pg_temp.book(3, '09:00', 'Lim Two', '09170000102', 'Dr Tee One')$$, 'slot_taken');
RESET ROLE;

\echo ===== slotCapacity 2
UPDATE clinics SET theme_config = theme_config || '{"slotCapacity": 2}' WHERE slug = 'demo-tier-a';
SET ROLE anon;
SELECT pg_temp.book(3, '09:00', 'Lim Two', '09170000102', 'Dr Tee One');
SELECT pg_temp.expect_error($$SELECT pg_temp.book(3, '09:00', 'Lim Three', '09170000103', 'Dr Tee One')$$, 'slot_taken');
-- any doctor: 2 per slot x 2 doctors = 4
SELECT pg_temp.book(3, '10:00', 'Any One', '09170000111');
SELECT pg_temp.book(3, '10:00', 'Any Two', '09170000112');
SELECT pg_temp.book(3, '10:00', 'Any Three', '09170000113');
SELECT pg_temp.book(3, '10:00', 'Any Four', '09170000114');
SELECT pg_temp.expect_error($$SELECT pg_temp.book(3, '10:00', 'Any Five', '09170000115')$$, 'slot_taken');
RESET ROLE;

\echo ===== maxDailyPerDoctor 3 with a per-doctor override of 1
UPDATE clinics SET theme_config = jsonb_set(theme_config || '{"maxDailyPerDoctor": 3}', '{doctors,1,maxDaily}', '1')
WHERE slug = 'demo-tier-a';
SET ROLE anon;
SELECT pg_temp.book(3, '11:00', 'Lim Four', '09170000104', 'Dr Tee One'); -- 3rd for Dr One that day
SELECT pg_temp.expect_error($$SELECT pg_temp.book(3, '11:30', 'Lim Five', '09170000105', 'Dr Tee One')$$, 'day_full');
SELECT pg_temp.book(4, '11:30', 'Lim Five', '09170000105', 'Dr Tee One'); -- next day is fine
SELECT pg_temp.book(3, '11:30', 'Two One', '09170000121', 'Dr Tee Two');
SELECT pg_temp.expect_error($$SELECT pg_temp.book(3, '12:00', 'Two Two', '09170000122', 'Dr Tee Two')$$, 'day_full');
RESET ROLE;

\echo ===== walk-ins and cancellations
-- A cancelled online booking frees a place.
UPDATE appointments SET status = 'cancelled' WHERE booking_ref = (
  SELECT a.booking_ref FROM appointments a JOIN patients p ON p.id = a.patient_id WHERE p.full_name = 'Two One');
SET ROLE anon;
SELECT pg_temp.book(3, '12:00', 'Two Two', '09170000122', 'Dr Tee Two');
RESET ROLE;
-- Walk-ins are never limited by the daily caps.
INSERT INTO appointments (clinic_id, patient_id, scheduled_at, visit_type, status, requested_doctor)
SELECT clinic_id, id, ((((now() AT TIME ZONE 'Asia/Manila')::date + 3)::text || ' 15:00')::timestamp AT TIME ZONE 'Asia/Manila'), 'walk_in', 'scheduled', 'Dr Tee Two'
FROM patients WHERE full_name = 'Lim One';

\echo ===== maxDailyPerBranch 8 (clinic-wide here; 8 online bookings already on day 3)
UPDATE clinics SET theme_config = theme_config || '{"maxDailyPerBranch": 8}' WHERE slug = 'demo-tier-a';
SET ROLE anon;
SELECT pg_temp.check(sum(bookings) = 8, 'counts: 8 active online on day 3 (walk-in and cancelled excluded)')
FROM get_online_booking_counts('a0000000-0000-4000-8000-00000000000a', (now() AT TIME ZONE 'Asia/Manila')::date + 3, (now() AT TIME ZONE 'Asia/Manila')::date + 3);
SELECT pg_temp.expect_error($$SELECT pg_temp.book(3, '16:00', 'Any Six', '09170000116')$$, 'day_full');
SELECT pg_temp.check(count(*) = 0, 'counts window capped at 62 days')
FROM get_online_booking_counts('a0000000-0000-4000-8000-00000000000a', '2020-01-01', '2030-01-01');
SELECT pg_temp.check(NOT EXISTS (
  SELECT 1 FROM get_online_booking_counts('a0000000-0000-4000-8000-00000000000a', (now() AT TIME ZONE 'Asia/Manila')::date, (now() AT TIME ZONE 'Asia/Manila')::date + 10) c
  WHERE c.requested_doctor ILIKE '%Lim%'), 'no patient data');
RESET ROLE;

\echo ===== bad theme values fall back safely
UPDATE clinics SET theme_config = theme_config || '{"slotCapacity": "lots", "maxDailyPerBranch": -1, "maxDailyPerDoctor": null}' WHERE slug = 'demo-tier-a';
SET ROLE anon;
SELECT pg_temp.book(5, '09:00', 'Lim Six', '09170000106', 'Dr Tee One');
SELECT pg_temp.expect_error($$SELECT pg_temp.book(5, '09:00', 'Lim Seven', '09170000107', 'Dr Tee One')$$, 'slot_taken');
RESET ROLE;

UPDATE clinics SET theme_config = (SELECT theme_config FROM saved_theme) WHERE slug = 'demo-tier-a';
DELETE FROM appointments WHERE clinic_id = 'a0000000-0000-4000-8000-00000000000a'
  AND patient_id IN (SELECT id FROM patients WHERE mobile_number LIKE '091700001%');
\echo ===== 010 OK
