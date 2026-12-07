-- 013 SQL tests: website images count toward storage, gallery limit per package.
-- Run with supabase/tests/run-local.sh.
\set ON_ERROR_STOP 1
CREATE OR REPLACE FUNCTION pg_temp.expect_error(sql text, expected text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE sql; EXCEPTION WHEN others THEN
    IF SQLERRM <> expected THEN RAISE EXCEPTION 'expected % got %', expected, SQLERRM; END IF; RETURN; END;
  RAISE EXCEPTION 'expected error % but succeeded: %', expected, sql;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT coalesce(ok, false) THEN RAISE EXCEPTION 'FAILED: %', label; END IF; END $$;
CREATE OR REPLACE FUNCTION pg_temp.photos(n int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('url', 'https://x.supabase.co/p' || g || '.webp')), '[]'::jsonb) FROM generate_series(1, n) g
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated, anon;

\echo ===== plan_max_gallery
SELECT pg_temp.check(plan_max_gallery('A') = 0 AND plan_max_gallery('B') = 24 AND plan_max_gallery('C') = 60, 'limits A0 B24 C60');

\echo ===== clinic-public images count toward storage
RESET ROLE;
SELECT storage_used_bytes AS c_before FROM clinics WHERE id = 'c0000000-0000-4000-8000-00000000000c' \gset
INSERT INTO storage.objects (bucket_id, name, metadata)
VALUES ('clinic-public', 'c0000000-0000-4000-8000-00000000000c/site/44444444-1111-4111-8111-111111111111.webp', '{"size":250000}');
SELECT pg_temp.check(storage_used_bytes = :c_before + 250000, 'insert adds bytes') FROM clinics WHERE id = 'c0000000-0000-4000-8000-00000000000c';
DELETE FROM storage.objects WHERE name LIKE 'c0000000-0000-4000-8000-00000000000c/site/44444444%';
SELECT pg_temp.check(storage_used_bytes = :c_before, 'delete frees bytes') FROM clinics WHERE id = 'c0000000-0000-4000-8000-00000000000c';
INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('avatars', 'c0000000-0000-4000-8000-00000000000c/x.png', '{"size":7}');
SELECT pg_temp.check(storage_used_bytes = :c_before, 'other buckets ignored') FROM clinics WHERE id = 'c0000000-0000-4000-8000-00000000000c';
DELETE FROM storage.objects WHERE bucket_id = 'avatars';

\echo ===== gallery limit in update_clinic_site
SET ROLE authenticated;
-- sales@demo owns all three demo clinics
SELECT set_config('request.jwt.claim.sub', 'd1000000-0000-4000-8000-0000000000d1', false);
SELECT pg_temp.check(jsonb_array_length(update_clinic_site('b0000000-0000-4000-8000-00000000000b',
  (SELECT theme_config FROM clinics WHERE id = 'b0000000-0000-4000-8000-00000000000b') || jsonb_build_object('gallery', pg_temp.photos(24)))->'gallery') = 24, 'B saves 24');
SELECT pg_temp.expect_error($$SELECT update_clinic_site('b0000000-0000-4000-8000-00000000000b',
  (SELECT theme_config FROM clinics WHERE id = 'b0000000-0000-4000-8000-00000000000b') || jsonb_build_object('gallery', pg_temp.photos(25)))$$, 'gallery_limit');
SELECT pg_temp.check(jsonb_array_length(update_clinic_site('c0000000-0000-4000-8000-00000000000c',
  (SELECT theme_config FROM clinics WHERE id = 'c0000000-0000-4000-8000-00000000000c') || jsonb_build_object('gallery', pg_temp.photos(60)))->'gallery') = 60, 'C saves 60');
SELECT pg_temp.expect_error($$SELECT update_clinic_site('c0000000-0000-4000-8000-00000000000c',
  (SELECT theme_config FROM clinics WHERE id = 'c0000000-0000-4000-8000-00000000000c') || jsonb_build_object('gallery', pg_temp.photos(61)))$$, 'gallery_limit');
SELECT pg_temp.expect_error($$SELECT update_clinic_site('a0000000-0000-4000-8000-00000000000a',
  (SELECT theme_config FROM clinics WHERE id = 'a0000000-0000-4000-8000-00000000000a') || jsonb_build_object('gallery', pg_temp.photos(1)))$$, 'gallery_limit');
SELECT pg_temp.check((SELECT details->>'gallery' FROM audit_logs WHERE clinic_id = 'c0000000-0000-4000-8000-00000000000c'
  AND action = 'clinic.site_updated' ORDER BY created_at DESC LIMIT 1) = '60', 'audit counts photos');

\echo ===== downgraded clinic keeps an over-limit gallery but cannot grow it
RESET ROLE;
-- Package A (limit 0) holding 3 photos from before a downgrade.
UPDATE clinics SET theme_config = theme_config || jsonb_build_object('gallery', pg_temp.photos(3)) WHERE id = 'a0000000-0000-4000-8000-00000000000a';
SET ROLE authenticated;
SELECT pg_temp.check(update_clinic_site('a0000000-0000-4000-8000-00000000000a',
  (SELECT theme_config FROM clinics WHERE id = 'a0000000-0000-4000-8000-00000000000a') || '{"tagline":"Still saves"}'::jsonb)->>'tagline' = 'Still saves', 'over-limit unchanged saves');
SELECT pg_temp.check(jsonb_array_length(update_clinic_site('a0000000-0000-4000-8000-00000000000a',
  (SELECT theme_config FROM clinics WHERE id = 'a0000000-0000-4000-8000-00000000000a') || jsonb_build_object('gallery', pg_temp.photos(2)))->'gallery') = 2, 'trimming saves');
SELECT pg_temp.expect_error($$SELECT update_clinic_site('a0000000-0000-4000-8000-00000000000a',
  (SELECT theme_config FROM clinics WHERE id = 'a0000000-0000-4000-8000-00000000000a') || jsonb_build_object('gallery', pg_temp.photos(3)))$$, 'gallery_limit');
RESET ROLE;
UPDATE clinics SET theme_config = theme_config - 'gallery' WHERE id = 'a0000000-0000-4000-8000-00000000000a';

\echo 013 OK
