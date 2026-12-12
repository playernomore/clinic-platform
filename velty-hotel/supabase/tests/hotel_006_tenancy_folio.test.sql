-- Tests for hotel_006_tenancy_folio.sql: strict tenant isolation. Run with tests/run-local.sh.
-- Tenant c001 owns demo-resort (a001 frontdesk, a003 owner, a004 housekeeping).
-- Tenant c002 owns other-inn (a005 owner). Both come from earlier test files.
\set ON_ERROR_STOP 1
SET search_path = hotel, pg_temp, extensions;

-- Give tenant c002 some data of its own.
INSERT INTO hotel.room_types (id, property_id, tenant_id, name, weekday_rate, weekend_rate)
VALUES ('00000000-0000-4000-8000-000000000901', '00000000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-00000000c001', -- spoofed: the trigger must replace it
        'Other Standard', 1500, 1800)
ON CONFLICT DO NOTHING;
INSERT INTO hotel.rooms (id, property_id, room_type_id, room_number)
VALUES ('00000000-0000-4000-8000-000000000902', '00000000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-000000000901', 'O1')
ON CONFLICT DO NOTHING;
INSERT INTO hotel.bookings (property_id, room_id, room_type_id, guest_name, check_in_date, check_out_date, status,
                            gross_room_total, net_total)
SELECT '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000902',
       '00000000-0000-4000-8000-000000000901', 'Other Guest', manila_today() + 40, manila_today() + 41, 'confirmed', 1500, 1500
 WHERE NOT EXISTS (SELECT 1 FROM hotel.bookings WHERE guest_name = 'Other Guest');

DO $$
DECLARE t TEXT; v_n INT;
BEGIN
  -- tenant_id always comes from the property, never from the caller.
  ASSERT (SELECT tenant_id FROM hotel.room_types WHERE id = '00000000-0000-4000-8000-000000000901')
         = '00000000-0000-4000-8000-00000000c002', 'spoofed tenant_id replaced';
  UPDATE hotel.rooms SET tenant_id = '00000000-0000-4000-8000-00000000c001' WHERE id = '00000000-0000-4000-8000-000000000902';
  ASSERT (SELECT tenant_id FROM hotel.rooms WHERE id = '00000000-0000-4000-8000-000000000902')
         = '00000000-0000-4000-8000-00000000c002', 'tenant_id cannot be moved';
  -- Every booking got a folio carrying its tenant.
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.bookings b LEFT JOIN hotel.folios f ON f.booking_id = b.id
                      WHERE f.id IS NULL OR f.tenant_id <> b.tenant_id), 'one folio per booking, same tenant';
  -- Every hotel table has a NOT NULL tenant_id and RLS on.
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'hotel' AND c.relkind = 'r' LOOP
    ASSERT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'hotel' AND table_name = t
                     AND column_name = 'tenant_id' AND is_nullable = 'NO'), t || ' has tenant_id';
    ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = format('hotel.%I', t)::regclass), t || ' has RLS';
    ASSERT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'hotel' AND tablename = t
                     AND policyname = t || '_tenant_fence' AND permissive = 'RESTRICTIVE'), t || ' has the tenant fence';
  END LOOP;
END $$;

-- Prove the fence on its own: open a deliberately leaky policy on rooms and
-- bookings; users still see only their own tenant's rows.
CREATE POLICY rooms_leaky_test ON hotel.rooms FOR SELECT TO authenticated USING (true);
CREATE POLICY bookings_leaky_test ON hotel.bookings FOR SELECT TO authenticated USING (true);

SET ROLE authenticated;
DO $$
DECLARE t TEXT; v_n INT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a005', true); -- tenant c002 owner
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'hotel' AND c.relkind = 'r' LOOP
    EXECUTE format('SELECT count(*) FROM hotel.%I WHERE tenant_id = %L', t, '00000000-0000-4000-8000-00000000c001') INTO v_n;
    ASSERT v_n = 0, format('c002 user sees %s rows of c001 in %s', v_n, t);
  END LOOP;
  ASSERT (SELECT count(*) FROM hotel.rooms) = 1, 'leaky policy still fenced to own tenant';

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true); -- tenant c001 desk
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'hotel' AND c.relkind = 'r' LOOP
    EXECUTE format('SELECT count(*) FROM hotel.%I WHERE tenant_id = %L', t, '00000000-0000-4000-8000-00000000c002') INTO v_n;
    ASSERT v_n = 0, format('c001 user sees %s rows of c002 in %s', v_n, t);
  END LOOP;
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.bookings WHERE guest_name = 'Other Guest'), 'other tenant booking hidden';

  -- Outsider with no tenant sees nothing at all.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a002', true);
  ASSERT (SELECT count(*) FROM hotel.rooms) = 0 AND (SELECT count(*) FROM hotel.bookings) = 0, 'outsider sees nothing';

  -- c002 owner cannot write into c001 even where it has a write policy (room setup).
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a005', true);
  BEGIN
    INSERT INTO hotel.room_types (property_id, name) VALUES ('00000000-0000-4000-8000-000000000001', 'Sneaky');
    RAISE EXCEPTION 'expected RLS violation';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  -- Housekeeping cannot read SC/PWD IDs or payments.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a004', true);
  ASSERT (SELECT count(*) FROM hotel.booking_sc_pwd) = 0 AND (SELECT count(*) FROM hotel.folio_payments) = 0,
         'housekeeping sees no SC/PWD IDs or payments';
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true);
  ASSERT (SELECT count(*) FROM hotel.booking_sc_pwd) >= 1, 'front desk sees SC/PWD entries';
END $$;
RESET ROLE;

DO $$
DECLARE v_other UUID;
BEGIN
  -- folio_summary refuses a user from another tenant.
  SELECT id INTO v_other FROM hotel.bookings WHERE guest_name = 'Other Guest';
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true);
  BEGIN
    PERFORM hotel.folio_summary(v_other);
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  -- Cancelling voids the folio.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a005', true);
  PERFORM hotel.cancel_booking(v_other);
  ASSERT (SELECT status FROM hotel.folios WHERE booking_id = v_other) = 'void', 'cancel voids folio';
END $$;

DROP POLICY rooms_leaky_test ON hotel.rooms;
DROP POLICY bookings_leaky_test ON hotel.bookings;
DO $$ BEGIN RAISE NOTICE 'hotel_006_tenancy_folio tests: ok'; END $$;
