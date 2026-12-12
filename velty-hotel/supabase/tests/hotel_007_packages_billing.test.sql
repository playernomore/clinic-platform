-- Tests for hotel_007_packages_billing.sql. Run with tests/run-local.sh.
-- Demo tenant c001 is on Package B; tenant c002 (other-inn) has no
-- subscription row, so it gets Package A limits on a trial.
\set ON_ERROR_STOP 1
SET search_path = hotel, pg_temp, extensions;

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-00000000a006', 'desk2@example.test'),
  ('00000000-0000-4000-8000-00000000a007', 'desk3@example.test')
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  c1 CONSTANT UUID := '00000000-0000-4000-8000-00000000c001';
  c2 CONSTANT UUID := '00000000-0000-4000-8000-00000000c002';
  p1 CONSTANT UUID := '00000000-0000-4000-8000-000000000001';
  v_e JSONB; v_proof UUID; v_bill JSONB;
BEGIN
  -- Entitlements: B from core; no row = A trial; add-ons stack.
  UPDATE core.subscriptions SET add_ons = '{}' WHERE tenant_id = c1; -- hotel_002's test turned DOT on
  v_e := hotel.entitlements(c1);
  ASSERT v_e ->> 'tier' = 'B' AND (v_e ->> 'max_rooms')::int = 25 AND (v_e ->> 'ical_sync')::boolean
         AND NOT (v_e ->> 'dot_reports')::boolean AND (v_e ->> 'storage_bytes')::bigint = 50 * 1073741824::bigint, v_e::text;
  v_e := hotel.entitlements(c2);
  ASSERT v_e ->> 'tier' = 'A' AND v_e ->> 'status' = 'trial' AND (v_e ->> 'max_desk_seats')::int = 2
         AND NOT (v_e ->> 'ical_sync')::boolean, v_e::text;
  INSERT INTO core.subscriptions (tenant_id, app_slug, tier, status, add_ons)
  VALUES (c2, 'hotel', 'A', 'active', '{"ical_sync": true, "dot_reports": true, "extra_room_blocks": 2}');
  v_e := hotel.entitlements(c2);
  ASSERT (v_e ->> 'ical_sync')::boolean AND (v_e ->> 'dot_reports')::boolean AND (v_e ->> 'max_rooms')::int = 28, v_e::text;
  ASSERT (hotel.entitlements(c1) ->> 'lgu_reports')::boolean = FALSE;
  UPDATE core.subscriptions SET tier = 'C' WHERE tenant_id = c1 AND app_slug = 'hotel';
  ASSERT (hotel.entitlements(c1) ->> 'max_properties')::int = 2 AND (hotel.entitlements(c1) ->> 'lgu_reports')::boolean;
  UPDATE core.subscriptions SET tier = 'B' WHERE tenant_id = c1 AND app_slug = 'hotel';

  -- Desk seats: Package A allows 2 (manager + frontdesk); owner/housekeeping are free.
  UPDATE core.subscriptions SET tier = 'A' WHERE tenant_id = c1 AND app_slug = 'hotel';
  INSERT INTO hotel.property_members (property_id, user_id, role)
  VALUES (p1, '00000000-0000-4000-8000-00000000a006', 'manager'); -- a001 frontdesk + a006 = 2
  BEGIN
    INSERT INTO hotel.property_members (property_id, user_id, role)
    VALUES (p1, '00000000-0000-4000-8000-00000000a007', 'frontdesk');
    RAISE EXCEPTION 'expected seat_limit_reached';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'seat_limit_reached', SQLERRM;
  END;
  INSERT INTO hotel.property_members (property_id, user_id, role)
  VALUES (p1, '00000000-0000-4000-8000-00000000a007', 'housekeeping'); -- free
  BEGIN
    UPDATE hotel.property_members SET role = 'frontdesk' WHERE user_id = '00000000-0000-4000-8000-00000000a007';
    RAISE EXCEPTION 'expected seat_limit_reached on promotion';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'seat_limit_reached', SQLERRM;
  END;
  UPDATE core.subscriptions SET tier = 'B' WHERE tenant_id = c1 AND app_slug = 'hotel';
  UPDATE hotel.property_members SET role = 'frontdesk' WHERE user_id = '00000000-0000-4000-8000-00000000a007'; -- B: unlimited
  DELETE FROM hotel.property_members WHERE user_id IN ('00000000-0000-4000-8000-00000000a006', '00000000-0000-4000-8000-00000000a007');

  -- Properties: 1 on A / B, 2 on C.
  BEGIN
    INSERT INTO hotel.properties (tenant_id, slug, name) VALUES (c2, 'other-inn-two', 'Other Inn Two');
    RAISE EXCEPTION 'expected property_limit_reached';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'property_limit_reached', SQLERRM;
  END;
  UPDATE core.subscriptions SET tier = 'C' WHERE tenant_id = c2;
  INSERT INTO hotel.properties (tenant_id, slug, name) VALUES (c2, 'other-inn-two', 'Other Inn Two');
  BEGIN
    INSERT INTO hotel.properties (tenant_id, slug, name) VALUES (c2, 'other-inn-three', 'Other Inn Three');
    RAISE EXCEPTION 'expected property_limit_reached on C';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'property_limit_reached', SQLERRM;
  END;
  DELETE FROM hotel.properties WHERE slug = 'other-inn-two';

  -- Suspended subscription: no new bookings; reads still work.
  UPDATE core.subscriptions SET status = 'suspended' WHERE tenant_id = c1;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true);
  BEGIN
    PERFORM hotel.create_frontdesk_booking('00000000-0000-4000-8000-000000000205', manila_today() + 60,
                                           manila_today() + 61, 2, 0, 'Late Payer', NULL);
    RAISE EXCEPTION 'expected subscription_suspended';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'subscription_suspended', SQLERRM;
  END;
  ASSERT (hotel.property_entitlements(p1) ->> 'can_write')::boolean = FALSE;
  UPDATE core.subscriptions SET status = 'active' WHERE tenant_id = c1;
  ASSERT hotel.property_entitlements(p1) ->> 'tier' = 'B';

  -- Payment proof: owner only, key must be under the tenant's billing folder.
  BEGIN
    PERFORM hotel.submit_payment_proof(p1, '00000000-0000-4000-8000-00000000a001', 'B', 'monthly', 3490, 'gcash',
                                       'GC-1', 'velty-hotel-vault', 'tenants/' || c1 || '/billing/a.jpg');
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM hotel.submit_payment_proof(p1, '00000000-0000-4000-8000-00000000a003', 'B', 'monthly', 3490, 'gcash',
                                       'GC-1', 'velty-hotel-vault', 'tenants/' || c2 || '/billing/a.jpg');
    RAISE EXCEPTION 'expected invalid_key';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  v_proof := hotel.submit_payment_proof(p1, '00000000-0000-4000-8000-00000000a003', 'B', 'annual', 35580, 'qr_ph',
                                        'QR-9', 'velty-hotel-vault', 'tenants/' || c1 || '/billing/b.jpg');
  ASSERT (SELECT status = 'pending' AND tenant_id = c1 AND app_slug = 'hotel' FROM core.payment_proofs WHERE id = v_proof);
  -- Submitting a proof never changes the subscription; VELTY Admin does that.
  ASSERT (SELECT status FROM core.subscriptions WHERE tenant_id = c1) = 'active';

  -- Billing tab: owner only.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a003', true);
  v_bill := hotel.my_billing(p1);
  ASSERT jsonb_array_length(v_bill -> 'proofs') = 1 AND (v_bill #>> '{usage,rooms}')::int = 5, v_bill::text;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true);
  BEGIN
    PERFORM hotel.my_billing(p1);
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  DELETE FROM core.subscriptions WHERE tenant_id = c2;
  RAISE NOTICE 'hotel_007_packages_billing tests: ok';
END $$;
