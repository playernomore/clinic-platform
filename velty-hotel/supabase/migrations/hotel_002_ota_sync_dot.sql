-- =============================================================================
-- VELTY Hotel: OTA iCal import + DOT monthly occupancy report.
-- Runs after hotel_001_init.sql (file names sort in apply order).
--
--   * rooms.ical_import_url is polled by the cron Worker through
--     /api/cron/ical-sync. Each calendar event becomes a confirmed booking with
--     source airbnb_ical / agoda_ical / bookingcom_ical / other_ical, keyed by
--     the event UID so repeat syncs update instead of duplicating. Future
--     imported stays that vanish from the feed are cancelled.
--   * An event that overlaps a stay already on the room is NOT imported (the
--     exclusion constraint would refuse it anyway); it is counted as a conflict
--     and shown to the front desk on the room.
--   * dot_monthly_report(): room nights, occupancy and guest arrivals / guest
--     nights by nationality for the DOT monthly report.
-- Idempotent: safe to run twice.
-- =============================================================================

ALTER TABLE hotel.bookings ADD COLUMN IF NOT EXISTS external_uid TEXT CHECK (char_length(external_uid) <= 255);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_room_external_uid
  ON hotel.bookings(room_id, external_uid) WHERE external_uid IS NOT NULL;

ALTER TABLE hotel.rooms
  ADD COLUMN IF NOT EXISTS ical_last_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ical_last_error TEXT CHECK (char_length(ical_last_error) <= 500);

-- Booking.com and other channels join Airbnb and Agoda as import sources.
DO $$
DECLARE v_name TEXT;
BEGIN
  SELECT conname INTO v_name FROM pg_constraint
   WHERE conrelid = 'hotel.bookings'::regclass AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%direct_web%' AND conname <> 'bookings_source_check_v2';
  IF v_name IS NOT NULL THEN EXECUTE format('ALTER TABLE hotel.bookings DROP CONSTRAINT %I', v_name); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_source_check_v2'
                 AND conrelid = 'hotel.bookings'::regclass) THEN
    ALTER TABLE hotel.bookings ADD CONSTRAINT bookings_source_check_v2 CHECK (source IN (
      'direct_web', 'walk_in', 'fb_viber', 'airbnb_ical', 'agoda_ical', 'bookingcom_ical', 'other_ical'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION hotel.ical_source_for_url(p_url TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_url ~* '^https://([a-z0-9-]+\.)*airbnb\.' THEN 'airbnb_ical'
    WHEN p_url ~* '^https://([a-z0-9-]+\.)*agoda\.' THEN 'agoda_ical'
    WHEN p_url ~* '^https://([a-z0-9-]+\.)*booking\.com' THEN 'bookingcom_ical'
    ELSE 'other_ical' END;
$$;

-- Rooms the cron Worker should poll: properties with the iCal add-on.
CREATE OR REPLACE FUNCTION hotel.ical_import_targets()
RETURNS TABLE (room_id UUID, property_id UUID, ical_import_url TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
  SELECT r.id, r.property_id, r.ical_import_url
    FROM hotel.rooms r JOIN hotel.properties p ON p.id = r.property_id
   WHERE hotel.entitled(p.tenant_id, 'ical_sync') AND r.ical_import_url IS NOT NULL
   ORDER BY r.ical_last_synced_at NULLS FIRST;
$$;

-- Applies one fetched calendar to one room. p_events: [{uid, start, end, summary}]
-- with start/end as YYYY-MM-DD (end exclusive). Returns counts.
CREATE OR REPLACE FUNCTION hotel.sync_ical_blocks(p_room_id UUID, p_events JSONB, p_error TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_room hotel.rooms;
  v_source TEXT;
  v_event JSONB;
  v_uid TEXT; v_start DATE; v_end DATE;
  v_existing hotel.bookings;
  v_found BOOLEAN;
  v_seen TEXT[] := ARRAY[]::TEXT[];
  v_added INT := 0; v_updated INT := 0; v_conflicts INT := 0; v_cancelled INT := 0;
  v_today DATE := hotel.manila_today();
BEGIN
  SELECT * INTO v_room FROM hotel.rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND OR v_room.ical_import_url IS NULL THEN RAISE EXCEPTION 'room_not_found' USING ERRCODE = 'P0002'; END IF;

  -- A failed fetch only records the error: never cancel stays because a feed was down.
  IF p_error IS NOT NULL OR p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
    UPDATE hotel.rooms SET ical_last_error = left(coalesce(p_error, 'invalid feed'), 500) WHERE id = p_room_id;
    RETURN jsonb_build_object('error', coalesce(p_error, 'invalid feed'));
  END IF;

  v_source := hotel.ical_source_for_url(v_room.ical_import_url);
  FOR v_event IN SELECT * FROM jsonb_array_elements(p_events) LOOP
    v_uid := left(nullif(btrim(v_event->>'uid'), ''), 255);
    BEGIN
      v_start := (v_event->>'start')::date;
      v_end := (v_event->>'end')::date;
    EXCEPTION WHEN others THEN CONTINUE;
    END;
    IF v_uid IS NULL OR v_start IS NULL OR v_end IS NULL OR v_end <= v_start
       OR v_end < v_today - 1 OR v_start > v_today + 400 OR v_end - v_start > 90 THEN
      CONTINUE;
    END IF;
    v_seen := v_seen || v_uid;

    SELECT * INTO v_existing FROM hotel.bookings WHERE room_id = p_room_id AND external_uid = v_uid;
    v_found := FOUND;
    IF v_found AND v_existing.check_in_date = v_start AND v_existing.check_out_date = v_end
       AND v_existing.status <> 'cancelled' THEN
      CONTINUE;
    END IF;
    IF NOT hotel.check_room_availability(p_room_id, v_start, v_end, v_existing.id) THEN
      v_conflicts := v_conflicts + 1;
      CONTINUE;
    END IF;
    IF v_found THEN
      UPDATE hotel.bookings SET check_in_date = v_start, check_out_date = v_end, status = 'confirmed'
       WHERE id = v_existing.id;
      v_updated := v_updated + 1;
    ELSE
      INSERT INTO hotel.bookings (
        property_id, booking_code, room_id, room_type_id, guest_name, check_in_date, check_out_date,
        adults, children, source, status, external_uid, gross_room_total, vat_exempt_deduction,
        sc_pwd_discount, net_total, amount_paid, confirmed_at
      ) VALUES (
        v_room.property_id, hotel.new_booking_code(), p_room_id, v_room.room_type_id,
        left(coalesce(nullif(btrim(v_event->>'summary'), ''), 'OTA guest'), 120), v_start, v_end,
        1, 0, v_source, 'confirmed', v_uid, 0, 0, 0, 0, 0, now()
      );
      v_added := v_added + 1;
    END IF;
  END LOOP;

  -- Future imported stays no longer in the feed were cancelled on the channel.
  UPDATE hotel.bookings SET status = 'cancelled'
   WHERE room_id = p_room_id AND external_uid IS NOT NULL AND status = 'confirmed'
     AND check_in_date >= v_today AND NOT (external_uid = ANY (v_seen));
  GET DIAGNOSTICS v_cancelled = ROW_COUNT;

  UPDATE hotel.rooms
     SET ical_last_synced_at = now(),
         ical_last_error = CASE WHEN v_conflicts > 0
           THEN format('%s calendar block(s) overlap stays already on this room', v_conflicts) END
   WHERE id = p_room_id;
  RETURN jsonb_build_object('added', v_added, 'updated', v_updated, 'cancelled', v_cancelled, 'conflicts', v_conflicts);
END $$;

-- DOT monthly report for one property and month (any day in the month).
-- Counts confirmed, checked-in and checked-out stays; OTA calendar blocks count
-- toward room nights but carry no guest details.
CREATE OR REPLACE FUNCTION hotel.dot_monthly_report(p_property_id UUID, p_month DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_from DATE := date_trunc('month', p_month)::date;
  v_to DATE := (date_trunc('month', p_month) + interval '1 month')::date;
  v_rooms INT;
  v_summary JSONB;
  v_nationalities JSONB;
BEGIN
  PERFORM hotel.vh_guard(p_property_id, ARRAY['owner', 'manager']);
  IF NOT EXISTS (SELECT 1 FROM hotel.properties WHERE id = p_property_id AND hotel.entitled(tenant_id, 'dot_reports')) THEN
    RAISE EXCEPTION 'addon_required' USING ERRCODE = '42501';
  END IF;
  IF p_month IS NULL THEN RAISE EXCEPTION 'invalid_dates' USING ERRCODE = '22023'; END IF;
  SELECT count(*) INTO v_rooms FROM hotel.rooms WHERE property_id = p_property_id;

  WITH stays AS (
    SELECT b.*,
           greatest(least(b.check_out_date, v_to) - greatest(b.check_in_date, v_from), 0) AS nights_in_month,
           (b.source NOT LIKE '%\_ical' ESCAPE '\') AS has_guest_details
      FROM hotel.bookings b
     WHERE b.property_id = p_property_id
       AND b.status IN ('confirmed', 'checked_in', 'checked_out')
       AND b.check_in_date < v_to AND b.check_out_date > v_from
  )
  SELECT jsonb_build_object(
           'month', to_char(v_from, 'YYYY-MM'),
           'rooms', v_rooms,
           'room_nights_available', v_rooms * (v_to - v_from),
           'room_nights_sold', coalesce(sum(nights_in_month), 0),
           'occupancy_rate', CASE WHEN v_rooms = 0 THEN 0
             ELSE round(100.0 * coalesce(sum(nights_in_month), 0) / (v_rooms * (v_to - v_from)), 2) END,
           'guest_arrivals', coalesce(sum(adults + children) FILTER (WHERE has_guest_details AND check_in_date >= v_from), 0),
           'guest_nights', coalesce(sum(nights_in_month * (adults + children)) FILTER (WHERE has_guest_details), 0),
           'ota_block_nights', coalesce(sum(nights_in_month) FILTER (WHERE NOT has_guest_details), 0),
           'average_length_of_stay', coalesce(round(avg(check_out_date - check_in_date)
             FILTER (WHERE has_guest_details AND check_in_date >= v_from), 2), 0)
         ),
         coalesce((
           SELECT jsonb_agg(jsonb_build_object('nationality', n.nationality, 'arrivals', n.arrivals, 'guest_nights', n.guest_nights)
                            ORDER BY n.nationality <> 'Philippines', n.arrivals DESC, n.nationality)
             FROM (
               SELECT coalesce(nullif(btrim(guest_nationality), ''), 'Not stated') AS nationality,
                      sum(adults + children) FILTER (WHERE check_in_date >= v_from) AS arrivals,
                      sum(nights_in_month * (adults + children)) AS guest_nights
                 FROM stays WHERE has_guest_details GROUP BY 1
             ) n
         ), '[]'::jsonb)
    INTO v_summary, v_nationalities
    FROM stays;
  RETURN v_summary || jsonb_build_object('nationalities', v_nationalities);
END $$;

REVOKE ALL ON FUNCTION hotel.ical_import_targets() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.sync_ical_blocks(UUID, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.dot_monthly_report(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION hotel.ical_import_targets(), hotel.sync_ical_blocks(UUID, JSONB, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION hotel.dot_monthly_report(UUID, DATE) TO authenticated, service_role;
