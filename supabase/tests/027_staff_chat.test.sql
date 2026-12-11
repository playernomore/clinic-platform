-- 027 SQL tests: staff chat rooms, direct-message privacy, files, quota,
-- add-on gating. Run with supabase/tests/run-local.sh.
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
\set OWNER_B '''b1000000-0000-4000-8000-0000000000b1'''
\set DOC '''b1000000-0000-4000-8000-0000000000c7'''
\set SEC '''b1000000-0000-4000-8000-0000000000c8'''
\set OWNER_A '''a1000000-0000-4000-8000-0000000000a1'''

\echo ===== setup: a doctor and a secretary in clinic B (Package B)
RESET ROLE;
UPDATE clinics SET plan_tier = 'B', storage_quota_bytes = 53687091200 WHERE id = :B;
UPDATE clinics SET plan_tier = 'A', has_staff_chat = FALSE WHERE id = :A;
INSERT INTO auth.users (id, email) VALUES (:DOC, 'doc-chat@test.local'), (:SEC, 'sec-chat@test.local') ON CONFLICT DO NOTHING;
INSERT INTO clinic_members (clinic_id, user_id, role, display_name) VALUES
  (:B, :DOC, 'doctor', 'Dr. Chat Test'), (:B, :SEC, 'secretary', NULL)
ON CONFLICT (clinic_id, user_id) DO UPDATE SET is_active = TRUE;
SELECT pg_temp.check((SELECT count(*) = 1 FROM upgrade_catalog WHERE code = 'addon_staff_chat' AND price_php = 190), 'catalog 190/mo');

\echo ===== package gating
SET ROLE authenticated;
SELECT pg_temp.as_user(:OWNER_A);
SELECT pg_temp.check(NOT clinic_has_chat(:A), 'A has no chat');
SELECT pg_temp.expect_error($$SELECT * FROM chat_room_list('a0000000-0000-4000-8000-00000000000a')$$, 'addon_required');
SELECT pg_temp.check(chat_unread_total(:A) = 0, 'A unread 0');
SELECT pg_temp.as_user(:SEC);
SELECT pg_temp.expect_error($$SELECT * FROM chat_room_list('a0000000-0000-4000-8000-00000000000a')$$, 'not_found');

\echo ===== General room and roster
SELECT pg_temp.check((SELECT count(*) = 1 FROM chat_room_list(:B) WHERE kind = 'general'), 'general created');
SELECT pg_temp.check((SELECT count(*) = 1 FROM chat_room_list(:B) WHERE kind = 'general'), 'general once');
SELECT pg_temp.check((SELECT name FROM chat_roster(:B) WHERE user_id = :DOC) = 'Dr. Chat Test', 'doctor display name');
SELECT pg_temp.check((SELECT name FROM chat_roster(:B) WHERE user_id = :SEC) = 'sec-chat@test.local', 'secretary email');

SELECT set_config('t.general', (SELECT room_id::text FROM chat_room_list(:B) WHERE kind = 'general'), false);
SELECT pg_temp.expect_error($$SELECT send_chat_message(current_setting('t.general')::uuid, '   ')$$, 'invalid_body');
SELECT pg_temp.check((send_chat_message(current_setting('t.general')::uuid, '  Patient in room 2 is ready  ')).body = 'Patient in room 2 is ready', 'send trims');
SELECT pg_temp.expect_error($$SELECT send_chat_message(current_setting('t.general')::uuid, 'x', 'a2000000-0000-4000-8000-000000000001')$$, 'invalid_patient');
SELECT pg_temp.check((send_chat_message(current_setting('t.general')::uuid, 'Charlie labs are back', 'b2000000-0000-4000-8000-000000000001')).patient_id IS NOT NULL, 'patient tag');

SELECT pg_temp.as_user(:DOC);
SELECT pg_temp.check((SELECT unread_count FROM chat_room_list(:B) WHERE kind = 'general') = 2, 'doctor sees 2 unread');
SELECT pg_temp.check(chat_unread_total(:B) = 2, 'unread total 2');
SELECT mark_chat_room_read(current_setting('t.general')::uuid);
SELECT pg_temp.check(chat_unread_total(:B) = 0, 'read clears');

\echo ===== direct messages are private to the two people
SELECT pg_temp.expect_error($$SELECT open_direct_room('b0000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-0000000000c7')$$, 'invalid_person');
SELECT pg_temp.expect_error($$SELECT open_direct_room('b0000000-0000-4000-8000-00000000000b', 'a1000000-0000-4000-8000-0000000000a1')$$, 'invalid_person');
SELECT set_config('t.dm', open_direct_room(:B, :SEC)::text, false);
SELECT pg_temp.check(open_direct_room(:B, :SEC)::text = current_setting('t.dm'), 'same room twice');
SELECT send_chat_message(current_setting('t.dm')::uuid, 'Can you call the next patient?');
SELECT pg_temp.as_user(:SEC);
SELECT pg_temp.check(open_direct_room(:B, :DOC)::text = current_setting('t.dm'), 'other side gets same room');
SELECT pg_temp.check((SELECT count(*) = 1 FROM chat_messages WHERE room_id = current_setting('t.dm')::uuid), 'secretary reads dm');
SELECT pg_temp.as_user(:OWNER_B);
SELECT pg_temp.check((SELECT count(*) = 0 FROM chat_messages WHERE room_id = current_setting('t.dm')::uuid), 'owner cannot read dm');
SELECT pg_temp.check((SELECT count(*) = 0 FROM chat_rooms WHERE id = current_setting('t.dm')::uuid), 'owner cannot see dm room');
SELECT pg_temp.expect_error($$SELECT send_chat_message(current_setting('t.dm')::uuid, 'hi')$$, 'not_found');
SELECT pg_temp.check((SELECT count(*) = 2 FROM chat_messages WHERE room_id = current_setting('t.general')::uuid), 'owner reads general');
SELECT pg_temp.as_user(:OWNER_A);
SELECT pg_temp.check((SELECT count(*) = 0 FROM chat_messages), 'other clinic reads nothing');
SELECT pg_temp.expect_error($$SELECT send_chat_message(current_setting('t.general')::uuid, 'hi')$$, 'not_found');

\echo ===== edit and delete
SELECT pg_temp.as_user(:DOC);
SELECT set_config('t.msg', (SELECT id::text FROM chat_messages WHERE room_id = current_setting('t.dm')::uuid LIMIT 1), false);
SELECT pg_temp.check((edit_chat_message(current_setting('t.msg')::uuid, 'Please call the next patient')).edited_at IS NOT NULL, 'edit own');
SELECT pg_temp.as_user(:SEC);
SELECT pg_temp.expect_error($$SELECT edit_chat_message(current_setting('t.msg')::uuid, 'nope')$$, 'forbidden');
SELECT pg_temp.expect_error($$SELECT delete_chat_message(current_setting('t.msg')::uuid)$$, 'forbidden');
-- The owner may remove a message in General.
SELECT pg_temp.as_user(:OWNER_B);
SELECT pg_temp.check(delete_chat_message((SELECT id FROM chat_messages WHERE room_id = current_setting('t.general')::uuid AND body LIKE 'Patient in room%')) IS NULL, 'owner deletes in general');
SELECT pg_temp.check((SELECT body = '' AND deleted_at IS NOT NULL FROM chat_messages WHERE room_id = current_setting('t.general')::uuid AND deleted_at IS NOT NULL), 'soft deleted');

\echo ===== files: path rules, size from storage, quota, audit, storage policies
RESET ROLE;
SELECT set_config('t.used', (SELECT storage_used_bytes::text FROM clinics WHERE id = :B), false);
INSERT INTO storage.objects (bucket_id, name, metadata) VALUES
  ('staff-files', 'b0000000-0000-4000-8000-00000000000b/chat/11111111-1111-4111-8111-111111111111.pdf', '{"size": 5000, "mimetype": "application/pdf"}'),
  ('staff-files', 'b0000000-0000-4000-8000-00000000000b/chat/22222222-2222-4222-8222-222222222222.png', '{"size": 7000, "mimetype": "image/png"}');
SELECT pg_temp.check((SELECT storage_used_bytes FROM clinics WHERE id = :B) = current_setting('t.used')::bigint + 12000, 'chat files count toward quota');
SET ROLE authenticated;
SELECT pg_temp.as_user(:SEC);
SELECT pg_temp.expect_error($$SELECT send_chat_message(current_setting('t.dm')::uuid, '', NULL, 'b0000000-0000-4000-8000-00000000000b/chat/../x.pdf', 'x.pdf')$$, 'invalid_path');
SELECT pg_temp.expect_error($$SELECT send_chat_message(current_setting('t.dm')::uuid, '', NULL, 'b0000000-0000-4000-8000-00000000000b/chat/33333333-3333-4333-8333-333333333333.pdf', 'x.pdf')$$, 'upload_missing');
SELECT pg_temp.check((SELECT file_size_bytes = 5000 AND file_name = 'CBC result.pdf' AND file_mime = 'application/pdf'
  FROM send_chat_message(current_setting('t.dm')::uuid, '', 'b2000000-0000-4000-8000-000000000001',
       'b0000000-0000-4000-8000-00000000000b/chat/11111111-1111-4111-8111-111111111111.pdf', 'CBC/result.pdf') AS m), 'file sent, name cleaned');
SELECT pg_temp.expect_error($$SELECT send_chat_message(current_setting('t.dm')::uuid, '', NULL, 'b0000000-0000-4000-8000-00000000000b/chat/11111111-1111-4111-8111-111111111111.pdf', 'again.pdf')$$, 'already_saved');
SELECT pg_temp.check((SELECT count(*) = 1 FROM audit_logs WHERE clinic_id = :B AND action = 'chat.file_shared' AND details->>'size' = '5000'
  AND NOT (details ? 'file_name')), 'file_shared audit without name');
-- Storage RLS: the doctor can read the DM file, the owner cannot.
SELECT pg_temp.check((SELECT count(*) = 1 FROM storage.objects WHERE bucket_id = 'staff-files' AND name LIKE '%11111111-1111%'), 'secretary sees file');
SELECT pg_temp.as_user(:OWNER_B);
SELECT pg_temp.check((SELECT count(*) = 0 FROM storage.objects WHERE bucket_id = 'staff-files' AND name LIKE '%11111111-1111%'), 'owner cannot see dm file');
-- A file in use cannot be removed; an unsent upload can.
DELETE FROM storage.objects WHERE bucket_id = 'staff-files' AND name LIKE '%11111111-1111%';
DELETE FROM storage.objects WHERE bucket_id = 'staff-files' AND name LIKE '%22222222-2222%';
RESET ROLE;
SELECT pg_temp.check((SELECT count(*) = 1 FROM storage.objects WHERE bucket_id = 'staff-files'), 'in-use file kept, unsent removed');
-- Upload policy: other clinic or wrong folder refused.
SET ROLE authenticated;
SELECT pg_temp.as_user(:SEC);
SELECT pg_temp.expect_error($$INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('staff-files', 'a0000000-0000-4000-8000-00000000000a/chat/44444444-4444-4444-8444-444444444444.pdf', '{}')$$, '%row-level security%');
SELECT pg_temp.expect_error($$INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('staff-files', 'b0000000-0000-4000-8000-00000000000b/other/44444444-4444-4444-8444-444444444444.pdf', '{}')$$, '%row-level security%');

\echo ===== delete a file message frees it for removal
SELECT set_config('t.filemsg', (SELECT id::text FROM chat_messages WHERE file_path LIKE '%11111111-1111%'), false);
SELECT pg_temp.check(delete_chat_message(current_setting('t.filemsg')::uuid) LIKE '%11111111-1111%.pdf', 'delete returns path');
SELECT pg_temp.check((SELECT file_name IS NULL AND patient_id IS NULL FROM chat_messages WHERE id = current_setting('t.filemsg')::uuid), 'file details cleared');
DELETE FROM storage.objects WHERE bucket_id = 'staff-files' AND name LIKE '%11111111-1111%';
RESET ROLE;
SELECT pg_temp.check((SELECT count(*) = 0 FROM storage.objects WHERE bucket_id = 'staff-files'), 'deleted file removable');
SELECT pg_temp.check((SELECT storage_used_bytes FROM clinics WHERE id = :B) = current_setting('t.used')::bigint, 'quota back');
SELECT pg_temp.check((SELECT count(*) = 1 FROM audit_logs WHERE clinic_id = :B AND action = 'chat.file_deleted'), 'file_deleted audit');

\echo ===== over quota
UPDATE clinics SET storage_quota_bytes = storage_used_bytes + 100 WHERE id = :B;
INSERT INTO storage.objects (bucket_id, name, metadata) VALUES
  ('staff-files', 'b0000000-0000-4000-8000-00000000000b/chat/55555555-5555-4555-8555-555555555555.pdf', '{"size": 5000, "mimetype": "application/pdf"}');
SET ROLE authenticated;
SELECT pg_temp.as_user(:SEC);
SELECT pg_temp.expect_error($$SELECT send_chat_message(current_setting('t.dm')::uuid, '', NULL, 'b0000000-0000-4000-8000-00000000000b/chat/55555555-5555-4555-8555-555555555555.pdf', 'big.pdf')$$, 'over_quota');
RESET ROLE;
DELETE FROM storage.objects WHERE bucket_id = 'staff-files';
UPDATE clinics SET storage_quota_bytes = 53687091200 WHERE id = :B;

\echo ===== deactivated staff lose access
UPDATE clinic_members SET is_active = FALSE WHERE clinic_id = :B AND user_id = :SEC;
SET ROLE authenticated;
SELECT pg_temp.as_user(:SEC);
SELECT pg_temp.check((SELECT count(*) = 0 FROM chat_messages), 'inactive reads nothing');
SELECT pg_temp.expect_error($$SELECT * FROM chat_room_list('b0000000-0000-4000-8000-00000000000b')$$, 'not_found');
SELECT pg_temp.as_user(:DOC);
SELECT pg_temp.expect_error($$SELECT open_direct_room('b0000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-0000000000c8')$$, 'invalid_person');
RESET ROLE;
UPDATE clinic_members SET is_active = TRUE WHERE clinic_id = :B AND user_id = :SEC;

\echo ===== Package A add-on switches chat on and off
SELECT apply_clinic_upgrade(:A, 'addon_staff_chat');
SELECT pg_temp.check((SELECT has_staff_chat FROM clinics WHERE id = :A), 'add-on on');
SELECT pg_temp.check((SELECT quantity = 1 AND monthly_price_php = 190 FROM clinic_addons WHERE clinic_id = :A AND code = 'addon_staff_chat'), 'counted in MRR');
SET ROLE authenticated;
SELECT pg_temp.as_user(:OWNER_A);
SELECT pg_temp.check((SELECT count(*) = 1 FROM chat_room_list(:A)), 'A general works');
RESET ROLE;
SELECT remove_clinic_addon(:A, 'addon_staff_chat');
SELECT pg_temp.check(NOT (SELECT has_staff_chat FROM clinics WHERE id = :A), 'add-on off');
SET ROLE authenticated;
SELECT pg_temp.as_user(:OWNER_A);
SELECT pg_temp.check((SELECT count(*) = 0 FROM chat_rooms), 'rooms hidden when off');
SELECT pg_temp.check(log_audit_event(:A, 'chat.file_downloaded', 'chat_messages', NULL, '{}') IS NOT NULL, 'audit accepts chat_messages');
RESET ROLE;

\echo ===== 027 OK
