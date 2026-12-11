-- 014 SQL tests: add-on catalog, apply_clinic_upgrade, invoices, requests,
-- max_branches, dispensary RLS. Run with supabase/tests/run-local.sh.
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

\set A '''a0000000-0000-4000-8000-00000000000a'''
\set B '''b0000000-0000-4000-8000-00000000000b'''
\set ADMIN '''d1000000-0000-4000-8000-0000000000d1'''

\echo ===== catalog and max_branches backfill
SELECT pg_temp.check((SELECT count(*) >= 12 FROM upgrade_catalog), '12+ catalog codes (027 adds staff chat)');
SELECT pg_temp.check((SELECT price_php = 490 AND billing_type = 'recurring' FROM upgrade_catalog WHERE code = 'addon_dispensary'), 'dispensary 490/mo');
SELECT pg_temp.check((SELECT billing_type = 'one_time' FROM upgrade_catalog WHERE code = 'service_setup_branding'), 'services one-time');
SELECT pg_temp.check((SELECT max_branches FROM clinics WHERE id = :A) = 1, 'A 1 branch');
SELECT pg_temp.check((SELECT max_branches FROM clinics WHERE id = :B) = 2, 'B 1 branch + 1 Extra Branch add-on (027 seed)');
SELECT pg_temp.check((SELECT max_branches FROM clinics WHERE slug = 'demo-tier-c') = 3, 'C up to 3 branches');

\echo ===== clinic users cannot apply upgrades
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', false);
SELECT pg_temp.expect_error($$SELECT apply_clinic_upgrade('a0000000-0000-4000-8000-00000000000a', 'addon_dispensary')$$, '%permission denied%');
SELECT pg_temp.expect_error($$SELECT remove_clinic_addon('a0000000-0000-4000-8000-00000000000a', 'addon_dispensary')$$, '%permission denied%');
UPDATE clinics SET has_dispensary = TRUE WHERE id = :A;
SELECT pg_temp.check((SELECT NOT has_dispensary FROM clinics WHERE id = :A), 'flag unchanged by direct update');
\echo ===== owners request; secretaries and strangers cannot
SELECT pg_temp.check((SELECT status = 'open' FROM request_clinic_upgrade(:A, 'addon_dispensary', 1, 'please')), 'owner request');
SELECT pg_temp.check((SELECT quantity = 2 FROM request_clinic_upgrade(:A, 'addon_dispensary', 2)), 'second request updates the open one');
SELECT pg_temp.check((SELECT count(*) = 1 FROM clinic_upgrade_requests WHERE clinic_id = :A), 'one open request');
SELECT pg_temp.expect_error($$SELECT request_clinic_upgrade('a0000000-0000-4000-8000-00000000000a', 'addon_nope')$$, 'unknown_code');
SELECT pg_temp.expect_error($$SELECT request_clinic_upgrade('b0000000-0000-4000-8000-00000000000b', 'addon_dispensary')$$, 'forbidden');
SELECT pg_temp.check((SELECT count(*) = 0 FROM clinic_upgrade_requests WHERE clinic_id = :B), 'owner A sees no B requests');
RESET ROLE;

\echo ===== flags, credits, seats, branches, storage
SET ROLE service_role;
SELECT apply_clinic_upgrade(:A, 'addon_dispensary', 1, NULL, :ADMIN);
SELECT apply_clinic_upgrade(:A, 'addon_dispensary', 1, NULL, :ADMIN);
SELECT apply_clinic_upgrade(:A, 'addon_custom_templates');
SELECT apply_clinic_upgrade(:A, 'addon_audit_logs');
SELECT apply_clinic_upgrade(:A, 'addon_sms_500', 2);
SELECT apply_clinic_upgrade(:A, 'addon_extra_doctor');
SELECT apply_clinic_upgrade(:A, 'addon_extra_branch');
SELECT apply_clinic_upgrade(:A, 'addon_storage_25gb');
SELECT apply_clinic_upgrade(:A, 'service_privacy_kit');
SELECT pg_temp.expect_error($$SELECT apply_clinic_upgrade('a0000000-0000-4000-8000-00000000000a', 'addon_nope')$$, 'unknown_code');
SELECT pg_temp.expect_error($$SELECT apply_clinic_upgrade('a0000000-0000-4000-8000-00000000000a', 'addon_sms_500', 0)$$, 'invalid_quantity');
RESET ROLE;
SELECT pg_temp.check((SELECT has_dispensary AND has_custom_templates AND has_audit_logs FROM clinics WHERE id = :A), 'flags on');
SELECT pg_temp.check((SELECT sms_credits_balance = 1000 FROM clinics WHERE id = :A), '1000 credits');
SELECT pg_temp.check((SELECT max_doctors = 2 AND max_branches = 2 AND storage_quota_bytes = 16106127360 + 26843545600 FROM clinics WHERE id = :A), 'limits raised');
SELECT pg_temp.check((SELECT quantity = 1 FROM clinic_addons WHERE clinic_id = :A AND code = 'addon_dispensary'), 'flag add-on stays quantity 1');
SELECT pg_temp.check((SELECT sum(quantity * monthly_price_php) = 490 + 249 + 290 + 390 + 490 + 290 FROM clinic_addons WHERE clinic_id = :A), 'MRR excludes credits and services');
SELECT pg_temp.check((SELECT count(*) = 0 FROM clinic_addons WHERE clinic_id = :A AND code IN ('addon_sms_500', 'service_privacy_kit')), 'no MRR rows for prepaid/one-time');
SELECT pg_temp.check((SELECT amount_php = 1000 AND billing_type = 'one_time' FROM clinic_upgrades WHERE clinic_id = :A AND code = 'service_privacy_kit'), 'service logged one-time');
SELECT pg_temp.check((SELECT balance_after = 1000 AND delta = 1000 AND reason = 'top_up' FROM sms_credit_ledger WHERE clinic_id = :A), 'ledger top-up');
SELECT pg_temp.check((SELECT status = 'applied' FROM clinic_upgrade_requests WHERE clinic_id = :A AND code = 'addon_dispensary'), 'request resolved');
SELECT pg_temp.check((SELECT count(*) >= 9 FROM audit_logs WHERE clinic_id = :A AND action = 'admin.upgrade_applied'), 'audited');

\echo ===== extra branch survives a package change, and the site check uses it
UPDATE clinics SET plan_tier = 'B' WHERE id = :A;
-- B has 1 branch since 027_plan_limits_site.
SELECT pg_temp.check((SELECT max_branches = 2 FROM clinics WHERE id = :A), 'B + 1 extra = 2');
UPDATE clinics SET plan_tier = 'A' WHERE id = :A;
SELECT pg_temp.check((SELECT max_branches = 2 FROM clinics WHERE id = :A), 'A + 1 extra = 2');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', false);
SELECT update_clinic_site(:A, (SELECT theme_config FROM clinics WHERE id = :A) || '{"branches":[{"name":"One"},{"name":"Two"}]}'::jsonb);
SELECT pg_temp.expect_error($$SELECT update_clinic_site('a0000000-0000-4000-8000-00000000000a',
  (SELECT theme_config FROM clinics WHERE id = 'a0000000-0000-4000-8000-00000000000a') || '{"branches":[{"name":"1"},{"name":"2"},{"name":"3"}]}'::jsonb)$$, 'branch_limit');
RESET ROLE;

\echo ===== removing add-ons
SET ROLE service_role;
SELECT remove_clinic_addon(:A, 'addon_dispensary');
SELECT remove_clinic_addon(:A, 'addon_extra_branch');
SELECT remove_clinic_addon(:A, 'addon_storage_25gb');
SELECT pg_temp.expect_error($$SELECT remove_clinic_addon('a0000000-0000-4000-8000-00000000000a', 'addon_storage_25gb')$$, 'not_active');
SELECT pg_temp.expect_error($$SELECT remove_clinic_addon('a0000000-0000-4000-8000-00000000000a', 'addon_extra_doctor', 2)$$, 'invalid_quantity');
RESET ROLE;
INSERT INTO auth.users (id, email) VALUES ('a2000000-0000-4000-8000-0000000000a2', 'doc2@x.test') ON CONFLICT DO NOTHING;
INSERT INTO auth.users (id, email) VALUES ('a3000000-0000-4000-8000-0000000000a3', 'doc3@x.test') ON CONFLICT DO NOTHING;
INSERT INTO clinic_members (clinic_id, user_id, role) VALUES (:A, 'a2000000-0000-4000-8000-0000000000a2', 'doctor'), (:A, 'a3000000-0000-4000-8000-0000000000a3', 'doctor');
SET ROLE service_role;
SELECT pg_temp.expect_error($$SELECT remove_clinic_addon('a0000000-0000-4000-8000-00000000000a', 'addon_extra_doctor')$$, 'seats_in_use');
RESET ROLE;
DELETE FROM clinic_members WHERE user_id IN ('a2000000-0000-4000-8000-0000000000a2', 'a3000000-0000-4000-8000-0000000000a3');
SELECT pg_temp.check((SELECT NOT has_dispensary AND max_branches = 1 AND storage_quota_bytes = 16106127360 FROM clinics WHERE id = :A), 'removed');
SELECT pg_temp.check((SELECT count(*) = 0 FROM clinic_addons WHERE clinic_id = :A AND code = 'addon_dispensary'), 'add-on row gone');

\echo ===== invoices: pay applies once
INSERT INTO sales_invoices (id, clinic_id, bill_to_name, status) VALUES ('f1400000-0000-4000-8000-000000000001', :B, 'Bayanihan', 'sent');
INSERT INTO sales_invoice_items (id, invoice_id, code, description, billing_type, quantity, unit_price_php, apply_on_payment) VALUES
  ('f1400000-0000-4000-8000-000000000011', 'f1400000-0000-4000-8000-000000000001', 'addon_sms_500', '500 SMS credits', 'prepaid', 1, 500, TRUE),
  ('f1400000-0000-4000-8000-000000000012', 'f1400000-0000-4000-8000-000000000001', 'service_setup_branding', 'Branding setup', 'one_time', 1, 2500, TRUE),
  ('f1400000-0000-4000-8000-000000000013', 'f1400000-0000-4000-8000-000000000001', 'addon_extra_doctor', 'Doctor seat renewal', 'recurring', 1, 390, FALSE);
SELECT max_doctors AS b_doctors FROM clinics WHERE id = :B \gset
SET ROLE service_role;
SELECT pay_sales_invoice('f1400000-0000-4000-8000-000000000001', 'GCash 123', :ADMIN);
SELECT pay_sales_invoice('f1400000-0000-4000-8000-000000000001');
RESET ROLE;
SELECT pg_temp.check((SELECT status = 'paid' AND paid_at IS NOT NULL AND payment_reference = 'GCash 123' FROM sales_invoices WHERE id = 'f1400000-0000-4000-8000-000000000001'), 'paid');
SELECT pg_temp.check((SELECT sms_credits_balance = 500 AND max_doctors = :b_doctors FROM clinics WHERE id = :B), 'credits once, renewal not applied');
SELECT pg_temp.check((SELECT count(*) = 2 FROM clinic_upgrades WHERE clinic_id = :B), 'two upgrades logged');
SELECT pg_temp.check((SELECT amount_php = 3390 FROM (SELECT sum(amount_php) amount_php FROM sales_invoice_items WHERE invoice_id = 'f1400000-0000-4000-8000-000000000001') t), 'line amounts');

\echo ===== invoice visibility
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-0000000000b1', false);
SELECT pg_temp.check((SELECT count(*) = 1 FROM sales_invoices), 'owner B sees own invoice');
SELECT pg_temp.check((SELECT count(*) = 3 FROM sales_invoice_items), 'and its lines');
SELECT pg_temp.expect_error($$INSERT INTO sales_invoices (bill_to_name) VALUES ('x')$$, '%permission denied%');
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', false);
SELECT pg_temp.check((SELECT count(*) = 0 FROM sales_invoices), 'owner A sees none');
RESET ROLE;

\echo ===== dispensary RLS needs the add-on
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-0000000000b1', false);
SELECT pg_temp.expect_error($$INSERT INTO dispensary_batches (clinic_id, medicine_name) VALUES ('b0000000-0000-4000-8000-00000000000b', 'Paracetamol')$$, '%row-level security%');
RESET ROLE;
SET ROLE service_role;
SELECT apply_clinic_upgrade(:B, 'addon_dispensary');
RESET ROLE;
SET ROLE authenticated;
-- (018 removed direct writes: stock goes through dispensary_receive_stock.)
SELECT dispensary_receive_stock(:B, 'Cetirizine 10mg', NULL, 'C1', (CURRENT_DATE + 365), 2, 100, 2.50);
SELECT pg_temp.check((SELECT count(*) = 1 FROM dispensary_batches), 'B reads its stock');
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', false);
SELECT pg_temp.check((SELECT count(*) = 0 FROM dispensary_batches), 'A sees none');
SELECT pg_temp.expect_error($$INSERT INTO dispensary_batches (clinic_id, medicine_name) VALUES ('b0000000-0000-4000-8000-00000000000b', 'x')$$, '%row-level security%');
RESET ROLE;

\echo ===== column checks
SELECT pg_temp.expect_error($$UPDATE appointments SET meeting_url = 'javascript:alert(1)' WHERE clinic_id = 'b0000000-0000-4000-8000-00000000000b'$$, '%meeting_url_check%');
SELECT pg_temp.expect_error($$UPDATE appointments SET consult_type = 'phone' WHERE clinic_id = 'b0000000-0000-4000-8000-00000000000b'$$, '%consult_type_check%');
SELECT pg_temp.check((SELECT clinic_has_templates(:B) AND clinic_has_templates('c0000000-0000-4000-8000-00000000000c')), 'templates on B/C');

\echo ===== cleanup
SET ROLE service_role;
SELECT remove_clinic_addon(:B, 'addon_dispensary');
SELECT remove_clinic_addon(:A, 'addon_custom_templates');
SELECT remove_clinic_addon(:A, 'addon_audit_logs');
SELECT remove_clinic_addon(:A, 'addon_extra_doctor');
RESET ROLE;
DELETE FROM dispensary_batches;
DELETE FROM sales_invoices;
DELETE FROM sms_credit_ledger;
DELETE FROM clinic_upgrades;
DELETE FROM clinic_upgrade_requests;
UPDATE clinics SET sms_credits_balance = 0;
\echo ===== 014 OK
