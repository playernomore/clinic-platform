-- Tests for velty_hotel_setup_guest_ids.sql. Run with tests/run-local.sh.
\set ON_ERROR_STOP 1
SET search_path = public, extensions;

DO $$
DECLARE
  v_pid CONSTANT UUID := '00000000-0000-4000-8000-000000000001';
  v_old TEXT; v_new TEXT; v_booking UUID; v_prev TEXT;
BEGIN
  -- Room limit: demo property has 5 rooms; cap at 6.
  UPDATE public.properties SET max_rooms = 6 WHERE id = v_pid;
  INSERT INTO public.rooms (property_id, room_type_id, room_number)
  VALUES (v_pid, '00000000-0000-4000-8000-000000000101', '104');
  BEGIN
    INSERT INTO public.rooms (property_id, room_type_id, room_number)
    VALUES (v_pid, '00000000-0000-4000-8000-000000000101', '105');
    RAISE EXCEPTION 'expected room_limit_reached';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'room_limit_reached', SQLERRM;
  END;
  DELETE FROM public.rooms WHERE property_id = v_pid AND room_number = '104';
  UPDATE public.properties SET max_rooms = 10 WHERE id = v_pid;

  -- Token rotation: owner only, old link dies.
  SELECT ical_export_token INTO v_old FROM public.room_types WHERE id = '00000000-0000-4000-8000-000000000102';
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true); -- frontdesk
  BEGIN
    PERFORM public.rotate_ical_export_token('00000000-0000-4000-8000-000000000102');
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a003', true); -- owner
  v_new := public.rotate_ical_export_token('00000000-0000-4000-8000-000000000102');
  ASSERT v_new <> v_old AND char_length(v_new) = 48;
  ASSERT NOT EXISTS (SELECT 1 FROM public.ical_blocked_ranges(v_old)), 'old token dead';

  -- Guest ID attach: key must live under this property's guest-ids folder.
  SELECT id INTO v_booking FROM public.bookings WHERE property_id = v_pid AND status <> 'cancelled' LIMIT 1;
  BEGIN
    PERFORM public.attach_guest_id(v_booking, v_pid, 'properties/other/guest-ids/x.jpg');
    RAISE EXCEPTION 'expected invalid_key';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  v_prev := public.attach_guest_id(v_booking, v_pid, 'properties/' || v_pid || '/guest-ids/a.jpg');
  ASSERT v_prev IS NULL;
  v_prev := public.attach_guest_id(v_booking, v_pid, 'properties/' || v_pid || '/guest-ids/b.jpg');
  ASSERT v_prev = 'properties/' || v_pid || '/guest-ids/a.jpg', 'returns replaced key';
  RAISE NOTICE 'velty_hotel_setup_guest_ids tests: ok';
END $$;

-- Owners/managers maintain room types and rooms directly under RLS; front desk can't.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', false);
DO $$ BEGIN
  UPDATE public.room_types SET weekday_rate = 1 WHERE property_id = '00000000-0000-4000-8000-000000000001';
  ASSERT NOT FOUND, 'frontdesk cannot edit rates';
END $$;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a003', false);
DO $$ BEGIN
  UPDATE public.room_types SET weekday_rate = 4600 WHERE id = '00000000-0000-4000-8000-000000000101';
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
    PERFORM public.add_room_photo(v_rt, v_pid, 'properties/other/photos/x.jpg');
    RAISE EXCEPTION 'expected invalid_key';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  FOR i IN 1..8 LOOP
    v_keys := public.add_room_photo(v_rt, v_pid, format('properties/%s/photos/p%s.jpg', v_pid, i));
  END LOOP;
  ASSERT jsonb_array_length(v_keys) = 8;
  BEGIN
    PERFORM public.add_room_photo(v_rt, v_pid, format('properties/%s/photos/p9.jpg', v_pid));
    RAISE EXCEPTION 'expected photo_limit_reached';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'photo_limit_reached', SQLERRM;
  END;
  ASSERT public.is_public_room_photo(v_pid, format('properties/%s/photos/p3.jpg', v_pid));
  ASSERT public.remove_room_photo(v_pid, format('properties/%s/photos/p3.jpg', v_pid));
  ASSERT NOT public.is_public_room_photo(v_pid, format('properties/%s/photos/p3.jpg', v_pid));
  ASSERT NOT public.remove_room_photo(v_pid, format('properties/%s/photos/p3.jpg', v_pid)), 'second removal is a no-op';
  ASSERT (SELECT jsonb_array_length(photos_r2_keys) FROM public.room_types WHERE id = v_rt) = 7;
  UPDATE public.room_types SET photos_r2_keys = '[]' WHERE id = v_rt;
  RAISE NOTICE 'room photo tests: ok';
END $$;
