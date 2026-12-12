-- 033 SQL tests: staff profiles. Owner and self read contact details; other staff do not.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM NOT LIKE pattern THEN RAISE EXCEPTION 'expected % got %', pattern, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', pattern, sql;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;
RESET ROLE;
\set C '''c0000000-0000-4000-8000-00000000000c'''
\set DOC '''33000000-0000-4000-8000-0000000000d1'''
\set SEC '''33000000-0000-4000-8000-0000000000e1'''
\set DOCM '''33000000-0000-4000-8000-0000000000d2'''
\set SECM '''33000000-0000-4000-8000-0000000000e2'''
INSERT INTO auth.users (id, email) VALUES (:DOC, 'doc-profile@test.local'), (:SEC, 'sec-profile@test.local') ON CONFLICT DO NOTHING;
INSERT INTO clinic_members (id, clinic_id, user_id, role) VALUES (:DOCM, :C, :DOC, 'doctor'), (:SECM, :C, :SEC, 'secretary')
ON CONFLICT DO NOTHING;

SET ROLE authenticated;
\echo ===== a staff member fills in their own profile; address needs consent
SELECT set_config('request.jwt.claim.sub', '33000000-0000-4000-8000-0000000000d1', false);
SELECT pg_temp.expect_error($$SELECT save_member_profile('33000000-0000-4000-8000-0000000000d2', 'Dr. Ana', 'ana@x.ph', '0917 123 4567', 'Pasig', '1990-01-02', FALSE)$$, 'consent_required');
SELECT save_member_profile(:DOCM, 'Dr. Ana', 'ana@x.ph', '0917 123 4567', 'Pasig', '1990-01-02', TRUE);
SELECT pg_temp.check(count(*) = 1 AND bool_and(consent_at IS NOT NULL AND consent_by = :DOC), 'self reads, consent kept')
FROM clinic_member_private WHERE member_id = :DOCM;
SELECT pg_temp.expect_error($$SELECT save_member_profile('33000000-0000-4000-8000-0000000000e2', 'X', NULL, NULL, NULL, NULL, FALSE)$$, 'forbidden');
SELECT pg_temp.expect_error($$SELECT save_member_profile('33000000-0000-4000-8000-0000000000d2', 'Dr. Ana', 'nope', NULL, NULL, NULL, FALSE)$$, 'invalid_email');
UPDATE clinic_member_private SET mobile = '1';
SELECT pg_temp.check(mobile = '0917 123 4567', 'no direct writes') FROM clinic_member_private WHERE member_id = :DOCM;

\echo ===== other staff see the name, not the contact details
SELECT set_config('request.jwt.claim.sub', '33000000-0000-4000-8000-0000000000e1', false);
SELECT pg_temp.check(count(*) = 0, 'secretary cannot read the doctor''s details') FROM clinic_member_private WHERE member_id = :DOCM;
SELECT pg_temp.check(display_name = 'Dr. Ana', 'secretary sees the name') FROM clinic_members WHERE id = :DOCM;

\echo ===== the owner reads and edits everyone; consent on file is kept
SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-0000000000c1', false);
SELECT pg_temp.check(mobile = '0917 123 4567', 'owner reads') FROM clinic_member_private WHERE member_id = :DOCM;
SELECT save_member_profile(:DOCM, 'Dr. Ana Cruz', 'ana@x.ph', NULL, 'Pasig City', '1990-01-02', FALSE);
SELECT pg_temp.check(consent_by = :DOC AND home_address = 'Pasig City', 'consent kept') FROM clinic_member_private WHERE member_id = :DOCM;
\echo removing address and birthday clears the consent
SELECT save_member_profile(:DOCM, 'Dr. Ana Cruz', NULL, NULL, NULL, NULL, FALSE);
SELECT pg_temp.check(consent_at IS NULL, 'consent cleared') FROM clinic_member_private WHERE member_id = :DOCM;

\echo ===== the owner of another clinic reads nothing
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', false);
SELECT pg_temp.check(count(*) = 0, 'owner A blind') FROM clinic_member_private WHERE member_id = :DOCM;
SELECT pg_temp.expect_error($$SELECT save_member_profile('33000000-0000-4000-8000-0000000000d2', 'X', NULL, NULL, NULL, NULL, FALSE)$$, 'forbidden');
RESET ROLE;
SELECT pg_temp.check(count(*) >= 3, 'audited') FROM audit_logs WHERE action = 'member.profile_updated' AND target_id = :DOCM;

DELETE FROM clinic_members WHERE id IN (:DOCM, :SECM);
\echo ===== 033 OK
