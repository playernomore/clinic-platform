-- 035 SQL tests: online video consultation (presence, public list, pay, start/end, refunds, add-on).
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE expected THEN RAISE EXCEPTION 'expected % got %', expected, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', expected, sql;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_user(uid text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', uid, false); $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

\set A '''a0000000-0000-4000-8000-00000000000a'''
\set B '''b0000000-0000-4000-8000-00000000000b'''
\set OWNER_A '''a1000000-0000-4000-8000-0000000000a1'''
\set DOC '''b1000000-0000-4000-8000-0000000000e7'''
\set SEC '''b1000000-0000-4000-8000-0000000000e8'''
\set H1 '''1111111111111111111111111111111111111111111111111111111111111111'''
\set H2 '''2222222222222222222222222222222222222222222222222222222222222222'''
\set H3 '''3333333333333333333333333333333333333333333333333333333333333333'''

\echo ===== setup: clinic B (Package B) with a doctor and a secretary; clinic A on Package A
RESET ROLE;
-- Supabase gives service_role access to every table; the local stubs don't.
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
UPDATE clinics SET plan_tier = 'B', status = 'active' WHERE id = :B;
UPDATE clinics SET plan_tier = 'A', has_video_consult = FALSE WHERE id = :A;
INSERT INTO auth.users (id, email) VALUES (:DOC, 'doc-video@test.local'), (:SEC, 'sec-video@test.local') ON CONFLICT DO NOTHING;
INSERT INTO clinic_members (clinic_id, user_id, role, display_name) VALUES
  (:B, :DOC, 'doctor', 'Dr. Video Test'), (:B, :SEC, 'secretary', NULL)
ON CONFLICT (clinic_id, user_id) DO UPDATE SET is_active = TRUE;
SELECT id AS doc_member FROM clinic_members WHERE clinic_id = :B AND user_id = :DOC \gset
UPDATE clinic_members SET prc_number = NULL WHERE id = :'doc_member';

\echo ===== catalog and gating
SELECT pg_temp.check((SELECT price_php = 490 FROM upgrade_catalog WHERE code = 'addon_video_consult'), 'catalog 490/mo');
SELECT pg_temp.check(clinic_has_video_consult(:B), 'Package B includes video');
SELECT pg_temp.check(NOT clinic_has_video_consult(:A), 'Package A needs the add-on');

\echo ===== settings need PayMongo keys before they can be switched on
SELECT pg_temp.expect_error($$INSERT INTO clinic_video_settings (clinic_id, enabled) VALUES ('b0000000-0000-4000-8000-00000000000b', TRUE)$$,
  '%clinic_video_settings_paymongo_check%');
INSERT INTO clinic_video_settings (clinic_id, enabled, fee_php, accept_minutes, paymongo_secret_enc)
VALUES (:B, FALSE, 600, 15, 'v1.sealed') ON CONFLICT (clinic_id) DO UPDATE SET enabled = FALSE, fee_php = 600, paymongo_secret_enc = 'v1.sealed';

\echo ===== clinic users cannot read the sealed keys or write presence directly
SET ROLE authenticated;
SELECT pg_temp.as_user(:DOC);
-- (run-local.sh grants table access back to authenticated, so RLS is what is tested here.)
SELECT pg_temp.check((SELECT count(*) = 0 FROM clinic_video_settings), 'sealed keys hidden');
SELECT pg_temp.expect_error($$INSERT INTO doctor_presence (member_id, clinic_id, status) SELECT id, clinic_id, 'online' FROM clinic_members LIMIT 1$$,
  '%row-level security%');

\echo ===== going online needs the feature switched on and a PRC number
SELECT pg_temp.expect_error($$SELECT set_doctor_presence('b0000000-0000-4000-8000-00000000000b', 'online')$$, '%not_enabled%');
RESET ROLE;
UPDATE clinic_video_settings SET enabled = TRUE WHERE clinic_id = :B;
SET ROLE authenticated;
SELECT pg_temp.expect_error($$SELECT set_doctor_presence('b0000000-0000-4000-8000-00000000000b', 'online')$$, '%prc_required%');
RESET ROLE;
UPDATE clinic_members SET prc_number = '0123456' WHERE id = :'doc_member';
SET ROLE authenticated;
SELECT pg_temp.check(set_doctor_presence(:B, 'online') = 'online', 'doctor online');
SELECT pg_temp.as_user(:SEC);
SELECT pg_temp.expect_error($$SELECT set_doctor_presence('b0000000-0000-4000-8000-00000000000b', 'online')$$, '%forbidden%');
SELECT pg_temp.check((SELECT count(*) = 1 FROM doctor_presence WHERE status = 'online'), 'secretary reads presence');

\echo ===== the public list shows the online doctor, never a stale one
SET ROLE anon;
SELECT pg_temp.check((public_video_doctors('demo-tier-b')->>'available')::boolean, 'available');
SELECT pg_temp.check(jsonb_array_length(public_video_doctors('demo-tier-b')->'doctors') = 1, 'one doctor online');
SELECT pg_temp.check((public_video_doctors('demo-tier-b')->'doctors'->0->>'prc_number') = '0123456', 'PRC shown');
SELECT pg_temp.check(NOT (public_video_doctors('demo-tier-a')->>'available')::boolean, 'A without add-on is unavailable');
RESET ROLE;
UPDATE doctor_presence SET last_seen_at = NOW() - INTERVAL '2 minutes' WHERE member_id = :'doc_member';
SELECT pg_temp.check(jsonb_array_length(public_video_doctors('demo-tier-b')->'doctors') = 0, 'stale heartbeat hidden');
UPDATE doctor_presence SET last_seen_at = NOW() WHERE member_id = :'doc_member';

\echo ===== only the server can create requests; consent is required
SET ROLE anon;
SELECT pg_temp.expect_error($$SELECT video_consult_request(NULL, NULL, 'x', '09171234567', NULL, NULL, 'v1', '1')$$, '%permission denied%');
RESET ROLE;
SET ROLE service_role;
SELECT pg_temp.expect_error(format($$SELECT video_consult_request(%L, %L, 'Juan Dela Cruz', '09171234567', NULL, NULL, '', %L)$$,
  'b0000000-0000-4000-8000-00000000000b', :'doc_member', :H1), '%consent_required%');
SELECT (video_consult_request(:B, :'doc_member', 'Juan  Dela Cruz', '09171234567', DATE '1990-01-02', 'Fever', 'tele-v1', :H1)).id AS vc1 \gset
SELECT pg_temp.check((SELECT status = 'pending_payment' AND fee_php = 600 AND full_name = 'Juan Dela Cruz' FROM video_consults WHERE id = :'vc1'), 'pending, fee copied');
SELECT pg_temp.check((SELECT count(*) = 1 FROM audit_logs WHERE target_id = :'vc1' AND action = 'video.consent_given'), 'consent logged');
SELECT (video_consult_request(:B, :'doc_member', 'Juan Dela Cruz', '09171234567', NULL, NULL, 'tele-v1', :H2)).id AS vc2 \gset
SELECT pg_temp.expect_error(format($$SELECT video_consult_request(%L, %L, 'Juan Dela Cruz', '09171234567', NULL, NULL, 'tele-v1', %L)$$,
  'b0000000-0000-4000-8000-00000000000b', :'doc_member', :H3), '%too_many_requests%');

\echo ===== paying less than the fee is refused; paying creates a checked-in teleconsult
SELECT pg_temp.expect_error(format($$SELECT video_consult_mark_paid(%L, 'pay_1', 100, FALSE)$$, :'vc1'), '%amount_mismatch%');
SELECT video_consult_mark_paid(:'vc1', 'pay_1', 600, FALSE);
SELECT video_consult_mark_paid(:'vc1', 'pay_1', 600, FALSE); -- webhook + read-back: idempotent
SELECT pg_temp.check((SELECT status = 'waiting' AND appointment_id IS NOT NULL AND paid_at IS NOT NULL FROM video_consults WHERE id = :'vc1'), 'waiting with visit');
SELECT pg_temp.check((SELECT a.status = 'waiting' AND a.consult_type = 'teleconsult' AND a.is_paid AND a.queue_number IS NOT NULL
  AND a.doctor_id = :'doc_member' AND a.booking_ref LIKE 'VC-%'
  FROM appointments a JOIN video_consults v ON v.appointment_id = a.id WHERE v.id = :'vc1'), 'visit in the live queue');

\echo ===== secretaries cannot start a call; the doctor can, and becomes busy
RESET ROLE;
SET ROLE authenticated;
SELECT pg_temp.as_user(:SEC);
SELECT pg_temp.expect_error(format($$SELECT video_consult_start(%L, 'm1')$$, :'vc1'), '%not_found%');
SELECT pg_temp.as_user(:DOC);
SELECT pg_temp.check((video_consult_start(:'vc1', 'mtg_1')).status = 'in_call', 'in call');
SELECT pg_temp.check((SELECT status = 'busy' FROM doctor_presence WHERE member_id = :'doc_member'), 'doctor busy');
SELECT pg_temp.check(set_doctor_presence(:B, 'online') = 'busy', 'heartbeat keeps busy during a call');
SELECT pg_temp.check((SELECT a.status = 'in_consult' FROM appointments a JOIN video_consults v ON v.appointment_id = a.id WHERE v.id = :'vc1'), 'visit in consult');
SELECT pg_temp.check((video_consult_end(:'vc1')).status = 'completed', 'ended');
SELECT pg_temp.check((SELECT status = 'online' FROM doctor_presence WHERE member_id = :'doc_member'), 'back online');

\echo ===== nobody accepts in time: refund due, visit cancelled, refund recorded
RESET ROLE;
SET ROLE service_role;
SELECT video_consult_mark_paid(:'vc2', 'pay_2', 600, FALSE);
RESET ROLE;
UPDATE video_consults SET waiting_since = NOW() - INTERVAL '20 minutes' WHERE id = :'vc2';
SET ROLE service_role;
SELECT pg_temp.check(video_consult_sweep(:B) = 1, 'one swept');
SELECT pg_temp.check((SELECT status = 'refund_due' FROM video_consults WHERE id = :'vc2'), 'refund due');
SELECT pg_temp.check((SELECT a.status = 'cancelled' FROM appointments a JOIN video_consults v ON v.appointment_id = a.id WHERE v.id = :'vc2'), 'visit cancelled');
SELECT pg_temp.check((video_consult_mark_refunded(:'vc2', 'ref_1', NULL)).status = 'refunded', 'refunded');

\echo ===== scheduled teleconsult gets a room for an existing visit
RESET ROLE;
SELECT id AS appt FROM appointments WHERE clinic_id = :B AND status = 'scheduled' LIMIT 1 \gset
SET ROLE authenticated;
SELECT pg_temp.as_user(:DOC);
SELECT pg_temp.check((video_consult_for_appointment(:'appt', :H3)).source = 'scheduled', 'scheduled row');
SELECT pg_temp.check((video_consult_for_appointment(:'appt', :H3)).status = 'waiting', 'same row, new link');

\echo ===== Package A add-on switches video on and off
RESET ROLE;
SELECT apply_clinic_upgrade(:A, 'addon_video_consult');
SELECT pg_temp.check(clinic_has_video_consult(:A), 'add-on on');
SELECT pg_temp.check((SELECT monthly_price_php = 490 FROM clinic_addons WHERE clinic_id = :A AND code = 'addon_video_consult'), 'counted in MRR');
SELECT remove_clinic_addon(:A, 'addon_video_consult');
SELECT pg_temp.check(NOT clinic_has_video_consult(:A), 'add-on off');

\echo ===== clean up
RESET ROLE;
DELETE FROM video_consults WHERE clinic_id = :B;
DELETE FROM doctor_presence WHERE clinic_id = :B;
DELETE FROM clinic_video_settings WHERE clinic_id = :B;
DELETE FROM appointments WHERE clinic_id = :B AND booking_ref LIKE 'VC-%';
DELETE FROM clinic_members WHERE user_id IN (:DOC, :SEC);
\echo ===== 035 OK
