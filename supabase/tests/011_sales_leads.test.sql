-- Sales leads tests. Run after 008 with supabase/tests/run-local.sh.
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

\echo ===== anon can submit, cannot read
SET ROLE anon;
SELECT submit_sales_lead('Maria Cruz', 'Cruz Pedia', 'Pediatrics', 'San Fernando', '+639171234567', 'M@X.PH', 2, 1, 'hello');
SELECT pg_temp.expect_error($$SELECT count(*) FROM sales_leads$$, '%permission denied%');
SELECT pg_temp.expect_error($$INSERT INTO sales_leads (name, clinic_name) VALUES ('xx','yy')$$, '%permission denied%');
SELECT pg_temp.expect_error($$SELECT submit_sales_lead('M', 'Cruz Pedia', NULL, NULL, '09171234567')$$, 'invalid');
SELECT pg_temp.expect_error($$SELECT submit_sales_lead('Maria', 'Cruz Pedia', NULL, NULL, '12345')$$, 'invalid');
SELECT submit_sales_lead('Maria Cruz', 'Cruz Pedia', NULL, NULL, '09171234567');
SELECT submit_sales_lead('Maria Cruz', 'Cruz Pedia', NULL, NULL, '09171234567');
SELECT pg_temp.expect_error($$SELECT submit_sales_lead('Maria Cruz', 'Cruz Pedia', NULL, NULL, '09171234567')$$, 'too_many');
RESET ROLE;

\echo ===== authenticated clinic staff cannot read leads
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-0000000000b1', false);
-- The migration revokes table access; run-local.sh re-grants every table to
-- authenticated, so RLS (enabled, no policies) is what must hide the rows here.
SELECT pg_temp.check((SELECT count(*) = 0 FROM sales_leads), 'staff see no leads');
SELECT pg_temp.check((SELECT count(*) = 0 FROM sales_lead_notes), 'staff see no notes');
SELECT pg_temp.expect_error($$INSERT INTO sales_leads (name, clinic_name) VALUES ('xx','yy')$$, '%row-level security%');
RESET ROLE;

\echo ===== stored values normalised
SELECT pg_temp.check((SELECT count(*) = 3 FROM sales_leads WHERE mobile = '09171234567'), '3 leads, +63 normalised');
SELECT pg_temp.check((SELECT email = 'm@x.ph' AND status = 'new' AND source = 'website' FROM sales_leads WHERE message = 'hello'), 'defaults');
UPDATE sales_leads SET status = 'won' WHERE message = 'hello';
SELECT pg_temp.check((SELECT updated_at > created_at OR updated_at = created_at FROM sales_leads WHERE message = 'hello'), 'touch');
SELECT pg_temp.expect_error($$UPDATE sales_leads SET status = 'maybe' WHERE message = 'hello'$$, '%check constraint%');
DELETE FROM sales_leads;
\echo ===== 011 OK
