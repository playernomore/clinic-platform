-- Tests for hotel_003_setup.sql. Run with tests/run-local.sh.
\set ON_ERROR_STOP 1
SET search_path = hotel, pg_temp, extensions;

DO $$
DECLARE
  v_pid CONSTANT UUID := '00000000-0000-4000-8000-000000000001';
  v_old TEXT; v_new TEXT;
BEGIN
  -- Room limit (package): demo has 5 rooms. Package A caps at 8.
  UPDATE core.subscriptions SET tier = 'A' WHERE tenant_id = '00000000-0000-4000-8000-00000000c001';
  INSERT INTO hotel.rooms (property_id, room_type_id, room_number)
  SELECT v_pid, '00000000-0000-4000-8000-000000000101', n FROM unnest(ARRAY['104', '105', '106']) n;
  BEGIN
    INSERT INTO hotel.rooms (property_id, room_type_id, room_number)
    VALUES (v_pid, '00000000-0000-4000-8000-000000000101', '107');
    RAISE EXCEPTION 'expected room_limit_reached';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'room_limit_reached', SQLERRM;
  END;
  -- +10 Extra Rooms add-on lifts the cap to 18.
  UPDATE core.subscriptions SET add_ons = add_ons || '{"extra_room_blocks": 1}'
   WHERE tenant_id = '00000000-0000-4000-8000-00000000c001';
  INSERT INTO hotel.rooms (property_id, room_type_id, room_number)
  VALUES (v_pid, '00000000-0000-4000-8000-000000000101', '107');
  DELETE FROM hotel.rooms WHERE property_id = v_pid AND room_number IN ('104', '105', '106', '107');
  UPDATE core.subscriptions SET tier = 'B', add_ons = add_ons - 'extra_room_blocks'
   WHERE tenant_id = '00000000-0000-4000-8000-00000000c001';

  -- Token rotation: owner only, old link dies.
  SELECT ical_export_token INTO v_old FROM hotel.room_types WHERE id = '00000000-0000-4000-8000-000000000102';
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true); -- frontdesk
  BEGIN
    PERFORM hotel.rotate_ical_export_token('00000000-0000-4000-8000-000000000102');
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a003', true); -- owner
  v_new := hotel.rotate_ical_export_token('00000000-0000-4000-8000-000000000102');
  ASSERT v_new <> v_old AND char_length(v_new) = 48;
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.ical_blocked_ranges(v_old)), 'old token dead';

  ASSERT to_regprocedure('hotel.attach_guest_id(uuid, uuid, text)') IS NULL, 'guest ID photo upload removed';
  RAISE NOTICE 'hotel_003_setup tests: ok';
END $$;

-- Owners/managers maintain room types and rooms directly under RLS; front desk can't.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', false);
DO $$ BEGIN
  UPDATE hotel.room_types SET weekday_rate = 1 WHERE property_id = '00000000-0000-4000-8000-000000000001';
  ASSERT NOT FOUND, 'frontdesk cannot edit rates';
END $$;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a003', false);
DO $$ BEGIN
  UPDATE hotel.room_types SET weekday_rate = 4600 WHERE id = '00000000-0000-4000-8000-000000000101';
  ASSERT FOUND, 'owner edits rates';
END $$;
RESET ROLE;

-- Room photos: property-scoped keys, max 8, removal.
DO $$
DECLARE
  v_pid CONSTANT UUID := '00000000-0000-4000-8000-000000000001';
  v_rt CONSTANT UUID := '00000000-0000-4000-8000-000000000101';
  v_keys JSONB;
BEGIN
  BEGIN
    PERFORM hotel.add_room_photo(v_rt, v_pid, 'properties/other/photos/x.jpg');
    RAISE EXCEPTION 'expected invalid_key';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  FOR i IN 1..8 LOOP
    v_keys := hotel.add_room_photo(v_rt, v_pid, format('properties/%s/photos/p%s.jpg', v_pid, i));
  END LOOP;
  ASSERT jsonb_array_length(v_keys) = 8;
  BEGIN
    PERFORM hotel.add_room_photo(v_rt, v_pid, format('properties/%s/photos/p9.jpg', v_pid));
    RAISE EXCEPTION 'expected photo_limit_reached';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'photo_limit_reached', SQLERRM;
  END;
  ASSERT hotel.is_public_room_photo(v_pid, format('properties/%s/photos/p3.jpg', v_pid));
  ASSERT hotel.remove_room_photo(v_pid, format('properties/%s/photos/p3.jpg', v_pid));
  ASSERT NOT hotel.is_public_room_photo(v_pid, format('properties/%s/photos/p3.jpg', v_pid));
  ASSERT NOT hotel.remove_room_photo(v_pid, format('properties/%s/photos/p3.jpg', v_pid)), 'second removal is a no-op';
  ASSERT (SELECT jsonb_array_length(photos_r2_keys) FROM hotel.room_types WHERE id = v_rt) = 7;
  UPDATE hotel.room_types SET photos_r2_keys = '[]' WHERE id = v_rt;
  RAISE NOTICE 'room photo tests: ok';
END $$;
