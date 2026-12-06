-- Reports add-on tests. Run after 007 with supabase/tests/run-local.sh.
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

-- Known history for clinic B on 2025-01-10 / 11 (Manila): patient P1 visited before (2025-01-02).
INSERT INTO patients (id, clinic_id, full_name, mobile_number, senior_pwd_id) VALUES
  ('e8000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'R1', '09180000001', NULL),
  ('e8000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-00000000000b', 'R2', '09180000002', 'SC-1'),
  ('e8000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-00000000000b', 'R3', '09180000003', NULL)
ON CONFLICT DO NOTHING;
INSERT INTO appointments (id, clinic_id, patient_id, scheduled_at, visit_type, status, branch_name, requested_doctor, hmo_provider, fee_php, checked_in_at, consult_started_at, completed_at)
VALUES
  ('e8000000-0000-4000-8000-0000000000a0','b0000000-0000-4000-8000-00000000000b','e8000000-0000-4000-8000-000000000001','2025-01-02 09:00+08','walk_in','completed','Kapitolyo','Dr. Jose Reyes',NULL,500,'2025-01-02 09:00+08','2025-01-02 09:10+08','2025-01-02 09:30+08'),
  ('e8000000-0000-4000-8000-0000000000a1','b0000000-0000-4000-8000-00000000000b','e8000000-0000-4000-8000-000000000001','2025-01-10 09:00+08','online_booking','completed','Kapitolyo','Dr. Jose Reyes','Maxicare',700,'2025-01-10 09:00+08','2025-01-10 09:20+08','2025-01-10 09:40+08'),
  ('e8000000-0000-4000-8000-0000000000a2','b0000000-0000-4000-8000-00000000000b','e8000000-0000-4000-8000-000000000002','2025-01-10 10:00+08','walk_in','completed','Ortigas','Dra. Ana Cruz',NULL,600,'2025-01-10 10:00+08','2025-01-10 10:10+08','2025-01-10 10:25+08'),
  ('e8000000-0000-4000-8000-0000000000a3','b0000000-0000-4000-8000-00000000000b','e8000000-0000-4000-8000-000000000003','2025-01-11 23:30+08','online_booking','no_show','Kapitolyo','Dr. Jose Reyes',NULL,NULL,NULL,NULL,NULL),
  ('e8000000-0000-4000-8000-0000000000a4','b0000000-0000-4000-8000-00000000000b','e8000000-0000-4000-8000-000000000003','2025-01-11 11:00+08','online_booking','cancelled','Kapitolyo',NULL,NULL,NULL,NULL,NULL,NULL),
  ('e8000000-0000-4000-8000-0000000000a5','b0000000-0000-4000-8000-00000000000b','e8000000-0000-4000-8000-000000000003','2025-01-12 00:30+08','walk_in','completed','Kapitolyo',NULL,NULL,999,NULL,NULL,NULL)
ON CONFLICT DO NOTHING;

\echo ===== add-on gate and roles
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000b1', false); -- owner B
SELECT pg_temp.expect_error($$SELECT clinic_report('b0000000-0000-4000-8000-00000000000b','2025-01-10','2025-01-11')$$, 'addon_required');
RESET ROLE;
UPDATE clinics SET reports_addon_enabled = true WHERE slug = 'demo-tier-b';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000c1', false); -- secretary B
SELECT pg_temp.expect_error($$SELECT clinic_report('b0000000-0000-4000-8000-00000000000b','2025-01-10','2025-01-11')$$, 'forbidden');
SELECT set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-0000000000a1', false); -- owner A, other clinic
SELECT pg_temp.expect_error($$SELECT clinic_report('b0000000-0000-4000-8000-00000000000b','2025-01-10','2025-01-11')$$, 'forbidden');
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000d1', false); -- doctor B
SELECT pg_temp.expect_error($$SELECT clinic_report('b0000000-0000-4000-8000-00000000000b','2025-01-11','2025-01-10')$$, 'invalid_range');

\echo ===== numbers on known data (doctor B, Jan 10-11 Manila)
CREATE TEMP TABLE r AS SELECT clinic_report('b0000000-0000-4000-8000-00000000000b','2025-01-10','2025-01-11') AS j;
SELECT pg_temp.check((j->'totals'->>'visits')::int = 4, 'visits (Jan 12 00:30 excluded)') FROM r;
SELECT pg_temp.check((j->'totals'->>'completed')::int = 2 AND (j->'totals'->>'no_show')::int = 1 AND (j->'totals'->>'cancelled')::int = 1, 'statuses') FROM r;
SELECT pg_temp.check((j->'totals'->>'online')::int = 3 AND (j->'totals'->>'walk_in')::int = 1, 'sources') FROM r;
SELECT pg_temp.check((j->'totals'->>'unique_patients')::int = 3 AND (j->'totals'->>'new_patients')::int = 2, 'new vs returning') FROM r;
SELECT pg_temp.check((j->'totals'->>'senior_pwd')::int = 1, 'senior') FROM r;
SELECT pg_temp.check((j->'totals'->>'fee_total')::numeric = 1300 AND (j->'totals'->>'fee_visits')::int = 2, 'fees') FROM r;
SELECT pg_temp.check((j->'wait'->>'avg_wait_min')::numeric = 15 AND (j->'wait'->>'max_wait_min')::numeric = 20 AND (j->'wait'->>'avg_consult_min')::numeric = 17.5, 'wait times') FROM r;
SELECT pg_temp.check(jsonb_array_length(j->'by_day') = 2 AND j->'by_day'->0->>'date' = '2025-01-10', 'by day (Manila dates)') FROM r;
SELECT pg_temp.check(EXISTS (SELECT 1 FROM jsonb_array_elements(j->'by_hour') h WHERE (h->>'hour')::int = 9 AND (h->>'visits')::int = 1), 'by hour') FROM r;
SELECT pg_temp.check((SELECT (x->>'visits')::int FROM jsonb_array_elements(j->'by_doctor') x WHERE x->>'name' = 'Dr. Jose Reyes') = 2, 'by doctor') FROM r;
SELECT pg_temp.check((SELECT (x->>'visits')::int FROM jsonb_array_elements(j->'by_payment') x WHERE x->>'name' = 'Maxicare') = 1, 'by payment') FROM r;
SELECT pg_temp.check(position('R1' IN j::text) = 0 AND position('0918' IN j::text) = 0, 'no names or numbers') FROM r;
SELECT pg_temp.check((clinic_report('b0000000-0000-4000-8000-00000000000b','2025-01-10','2025-01-11','Ortigas')->'totals'->>'visits')::int = 1, 'branch filter');
RESET ROLE;

\echo ===== Package C demo has reports (flag set by 009 / seed), A does not
SELECT pg_temp.check(clinic_has_reports('c0000000-0000-4000-8000-00000000000c') AND NOT clinic_has_reports('a0000000-0000-4000-8000-00000000000a'), 'C on, A off');
\echo ===== 008 OK
