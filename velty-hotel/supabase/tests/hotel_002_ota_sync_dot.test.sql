-- Tests for hotel_002_ota_sync_dot.sql. Run with tests/run-local.sh.
\set ON_ERROR_STOP 1
SET search_path = hotel, pg_temp, extensions;

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-4000-8000-00000000a003', 'owner@example.test') ON CONFLICT DO NOTHING;
INSERT INTO hotel.property_members (property_id, user_id, role)
VALUES ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a003', 'owner') ON CONFLICT DO NOTHING;

DO $$
DECLARE
  v_room CONSTANT UUID := '00000000-0000-4000-8000-000000000205'; -- Villa B
  v_today DATE := hotel.manila_today();
  v_res JSONB;
  v_n INT;
  v_report JSONB;
  v_month DATE := date_trunc('month', hotel.manila_today() + 40)::date;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  ASSERT hotel.ical_source_for_url('https://www.airbnb.com/calendar/ical/1.ics?s=x') = 'airbnb_ical';
  ASSERT hotel.ical_source_for_url('https://admin.booking.com/hotel/ical.html?t=x') = 'bookingcom_ical';
  ASSERT hotel.ical_source_for_url('https://ycs.agoda.com/x.ics') = 'agoda_ical';
  ASSERT hotel.ical_source_for_url('https://example.com/x.ics') = 'other_ical';

  UPDATE hotel.rooms SET ical_import_url = 'https://www.airbnb.com/calendar/ical/1.ics' WHERE id = v_room;
  ASSERT EXISTS (SELECT 1 FROM hotel.ical_import_targets() t WHERE t.room_id = v_room), 'target listed';

  -- Import two blocks.
  v_res := hotel.sync_ical_blocks(v_room, jsonb_build_array(
    jsonb_build_object('uid', 'abc@airbnb', 'start', v_today + 10, 'end', v_today + 13, 'summary', 'Reserved'),
    jsonb_build_object('uid', 'def@airbnb', 'start', v_today + 20, 'end', v_today + 22, 'summary', 'Airbnb (Not available)')));
  ASSERT v_res->>'added' = '2', v_res::text;
  ASSERT (SELECT count(*) FROM hotel.bookings WHERE room_id = v_room AND source = 'airbnb_ical' AND status = 'confirmed') = 2;

  -- Same feed again: no changes. Moved event: updated. Missing event: cancelled.
  v_res := hotel.sync_ical_blocks(v_room, jsonb_build_array(
    jsonb_build_object('uid', 'abc@airbnb', 'start', v_today + 10, 'end', v_today + 13)));
  ASSERT v_res->>'added' = '0' AND v_res->>'updated' = '0' AND v_res->>'cancelled' = '1', v_res::text;
  v_res := hotel.sync_ical_blocks(v_room, jsonb_build_array(
    jsonb_build_object('uid', 'abc@airbnb', 'start', v_today + 11, 'end', v_today + 14)));
  ASSERT v_res->>'updated' = '1', v_res::text;

  -- A block overlapping a direct stay is a conflict, not an import.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a003', true);
  PERFORM hotel.create_frontdesk_booking(v_room, v_today + 30, v_today + 32, 2, 0, 'Direct Guest', NULL);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  v_res := hotel.sync_ical_blocks(v_room, jsonb_build_array(
    jsonb_build_object('uid', 'abc@airbnb', 'start', v_today + 11, 'end', v_today + 14),
    jsonb_build_object('uid', 'ghi@airbnb', 'start', v_today + 31, 'end', v_today + 33)));
  ASSERT v_res->>'conflicts' = '1', v_res::text;
  ASSERT (SELECT ical_last_error FROM hotel.rooms WHERE id = v_room) LIKE '1 calendar block%';

  -- A failed fetch records the error and cancels nothing.
  v_res := hotel.sync_ical_blocks(v_room, NULL, 'HTTP 503');
  ASSERT (SELECT ical_last_error FROM hotel.rooms WHERE id = v_room) = 'HTTP 503';
  ASSERT (SELECT status FROM hotel.bookings WHERE room_id = v_room AND external_uid = 'abc@airbnb') = 'confirmed';

  -- DOT report: needs the add-on; owner only;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a003', true);
  BEGIN
    PERFORM hotel.dot_monthly_report('00000000-0000-4000-8000-000000000001', v_month);
    RAISE EXCEPTION 'expected addon_required';
  EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM = 'addon_required', SQLERRM;
  END;
  UPDATE core.subscriptions SET add_ons = add_ons || '{"dot_reports": true}' WHERE tenant_id = '00000000-0000-4000-8000-00000000c001';
  -- Counts room nights and arrivals by nationality.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a003', true);
  PERFORM hotel.create_frontdesk_booking('00000000-0000-4000-8000-000000000204', v_month + 2, v_month + 5, 3, 1, 'Kim Family', NULL);
  UPDATE hotel.bookings SET guest_nationality = 'South Korea' WHERE guest_name = 'Kim Family';
  PERFORM hotel.create_frontdesk_booking('00000000-0000-4000-8000-000000000204', v_month + 6, v_month + 8, 2, 0, 'Reyes', NULL);
  v_report := hotel.dot_monthly_report('00000000-0000-4000-8000-000000000001', v_month + 14);
  ASSERT v_report->>'rooms' = '5', v_report::text;
  ASSERT (v_report->>'room_nights_sold')::int >= 5, v_report::text;
  ASSERT (SELECT (e->>'arrivals')::int FROM jsonb_array_elements(v_report->'nationalities') e WHERE e->>'nationality' = 'South Korea') = 4,
         v_report::text;
  ASSERT (SELECT (e->>'guest_nights')::int FROM jsonb_array_elements(v_report->'nationalities') e WHERE e->>'nationality' = 'South Korea') = 12;
  ASSERT (v_report->'nationalities'->0->>'nationality') = 'Philippines', 'Philippines listed first';

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true); -- frontdesk
  BEGIN
    PERFORM hotel.dot_monthly_report('00000000-0000-4000-8000-000000000001', v_month);
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'hotel_002_ota_sync_dot tests: ok';
END $$;
