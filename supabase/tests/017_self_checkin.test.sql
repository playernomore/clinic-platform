-- 017 SQL tests: QR arrival check-in and self walk-ins.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;
\set B '''b0000000-0000-4000-8000-00000000000b'''

-- A fresh booked visit later today for a patient of clinic B.
INSERT INTO patients (id, clinic_id, full_name, mobile_number)
VALUES ('b2000000-0000-4000-8000-0000000000f7', :B, 'Demo Patient Foxglove', '09170000077') ON CONFLICT (id) DO NOTHING;
INSERT INTO appointments (id, clinic_id, patient_id, scheduled_at, visit_type, status, branch_name)
VALUES ('e3000000-0000-4000-8000-0000000000f7', :B, 'b2000000-0000-4000-8000-0000000000f7',
        (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '23 hours', 'online_booking', 'scheduled', 'Kapitolyo')
ON CONFLICT (id) DO NOTHING;

\echo ===== internals are not callable
SET ROLE anon;
DO $$ BEGIN
  PERFORM self_check_in_appointment('e3000000-0000-4000-8000-0000000000f7', 'x');
  RAISE EXCEPTION 'should be denied';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;

\echo ===== check in for a visit today (name + mobile)
SELECT pg_temp.check(public_check_in(:B, 'Demo Patient Foxglove', '0917 000 0076')->>'error' = 'not_found', 'wrong mobile');
SELECT pg_temp.check(public_check_in(:B, 'Someone Else', '09170000077')->>'error' = 'not_found', 'wrong name');
SELECT pg_temp.check(public_check_in(:B, 'x', '123')->>'error' = 'invalid_input', 'bad input');
SELECT public_check_in(:B, '  demo patient   FOXGLOVE ', '+63 917 000 0077') AS t \gset
SELECT pg_temp.check((:'t')::jsonb->>'result' = 'checked_in' AND ((:'t')::jsonb->>'queue_number')::int >= 1, 'checked in');
SELECT pg_temp.check(position('Foxglove' IN :'t') = 0, 'no name in ticket');
SELECT pg_temp.check(public_check_in(:B, 'Demo Patient Foxglove', '09170000077')->>'result' = 'already_in', 'idempotent');
SELECT pg_temp.check(public_check_in('a0000000-0000-4000-8000-00000000000a', 'Demo Patient Foxglove', '09170000077')->>'error' = 'not_found', 'other clinic');
RESET ROLE;
SELECT pg_temp.check((SELECT status = 'waiting' AND self_checked_in AND checked_in_at IS NOT NULL FROM appointments WHERE id = 'e3000000-0000-4000-8000-0000000000f7'), 'row updated');
SELECT pg_temp.check((SELECT count(*) = 1 FROM audit_logs WHERE action = 'queue.self_check_in' AND target_id = 'e3000000-0000-4000-8000-0000000000f7'), 'audited');

\echo ===== walk-ins: on by default, once per mobile per day, can be turned off
SET ROLE anon;
SELECT pg_temp.check(public_check_in(:B, 'New Walkin Person', '09179990001', 'Kapitolyo', false)->>'error' = 'not_found', 'needs walk-in flag');
SELECT public_check_in(:B, 'New Walkin Person', '09179990001', 'Nowhere Branch', true) AS w \gset
SELECT pg_temp.check((:'w')::jsonb->>'result' = 'walk_in' AND (:'w')::jsonb->>'branch_name' IS NULL, 'walk in, unknown branch dropped');
SELECT pg_temp.check(public_check_in(:B, 'New Walkin Person', '09179990001', NULL, true)->>'result' = 'already_in', 'same person again');
RESET ROLE;
UPDATE appointments SET status = 'completed' WHERE patient_id = (SELECT id FROM patients WHERE mobile_number = '09179990001');
SET ROLE anon;
SELECT pg_temp.check(public_check_in(:B, 'New Walkin Person', '09179990001', NULL, true)->>'error' = 'walk_in_limit', 'once per day');
RESET ROLE;
UPDATE clinics SET theme_config = theme_config || '{"selfWalkIns": false}'::jsonb WHERE id = :B;
SET ROLE anon;
SELECT pg_temp.check(public_check_in(:B, 'Another Person', '09179990002', NULL, true)->>'error' = 'walk_ins_off', 'off');
RESET ROLE;
UPDATE clinics SET theme_config = theme_config - 'selfWalkIns' WHERE id = :B;

\echo ===== queue board: numbers only
SET ROLE anon;
SELECT pg_temp.check((public_queue_board(:B, 'Kapitolyo')->>'waiting')::int >= 1, 'waiting count');
SELECT pg_temp.check(public_queue_board(:B, 'Kapitolyo') ? 'now_serving', 'now serving key');
SELECT pg_temp.check(position('Demo' IN public_queue_board(:B, 'Kapitolyo')::text) = 0, 'no names');
RESET ROLE;
\echo ===== 017 OK
