-- =============================================================================
-- VELTY Hotel: room setup limits and guest ID uploads.
-- Runs after velty_hotel_ota_sync_dot.sql (file names sort in apply order).
--
--   * rooms: a property can't have more rooms than properties.max_rooms (its
--     plan), whoever inserts them.
--   * rotate_ical_export_token(): owners / managers issue a new export link
--     when an old one leaked; the old link stops working at once.
--   * attach_guest_id(): service role only (the Pages Function has stored the
--     photo in R2). Returns the replaced key so the Function can delete it.
-- Idempotent: safe to run twice.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_max_rooms()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_max INT; v_count INT;
BEGIN
  -- Serialise concurrent inserts for one property so the count is exact.
  PERFORM pg_advisory_xact_lock(hashtextextended('velty_rooms:' || NEW.property_id::text, 0));
  SELECT max_rooms INTO v_max FROM public.properties WHERE id = NEW.property_id;
  SELECT count(*) INTO v_count FROM public.rooms WHERE property_id = NEW.property_id;
  IF v_count >= v_max THEN
    RAISE EXCEPTION 'room_limit_reached' USING ERRCODE = 'P0001', DETAIL = format('max_rooms = %s', v_max);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_rooms_max ON public.rooms;
CREATE TRIGGER trg_rooms_max BEFORE INSERT ON public.rooms
  FOR EACH ROW EXECUTE FUNCTION public.enforce_max_rooms();

CREATE OR REPLACE FUNCTION public.rotate_ical_export_token(p_room_type_id UUID)
RETURNS TEXT LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_property UUID; v_token TEXT := encode(extensions.gen_random_bytes(24), 'hex');
BEGIN
  SELECT property_id INTO v_property FROM public.room_types WHERE id = p_room_type_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'room_type_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.vh_guard(v_property, ARRAY['owner', 'manager']);
  UPDATE public.room_types SET ical_export_token = v_token WHERE id = p_room_type_id;
  RETURN v_token;
END $$;

CREATE OR REPLACE FUNCTION public.attach_guest_id(p_booking_id UUID, p_property_id UUID, p_key TEXT)
RETURNS TEXT LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old TEXT; v_status TEXT;
BEGIN
  SELECT guest_id_r2_key, status INTO v_old, v_status FROM public.bookings
   WHERE id = p_booking_id AND property_id = p_property_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'booking_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_status = 'cancelled' THEN RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001'; END IF;
  IF p_key IS NULL OR p_key NOT LIKE 'properties/' || p_property_id::text || '/guest-ids/%' THEN
    RAISE EXCEPTION 'invalid_key' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bookings SET guest_id_r2_key = p_key WHERE id = p_booking_id;
  RETURN v_old;
END $$;

REVOKE ALL ON FUNCTION public.enforce_max_rooms() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rotate_ical_export_token(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.attach_guest_id(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rotate_ical_export_token(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.attach_guest_id(UUID, UUID, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- Room photos (room_types.photos_r2_keys), service role only: the Pages
-- Function has checked the staff role and stored the image in R2.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_room_photo(p_room_type_id UUID, p_property_id UUID, p_key TEXT)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_keys JSONB;
BEGIN
  SELECT coalesce(photos_r2_keys, '[]'::jsonb) INTO v_keys FROM public.room_types
   WHERE id = p_room_type_id AND property_id = p_property_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'room_type_not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_key IS NULL OR p_key NOT LIKE 'properties/' || p_property_id::text || '/photos/%' THEN
    RAISE EXCEPTION 'invalid_key' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(v_keys) >= 8 THEN RAISE EXCEPTION 'photo_limit_reached' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.room_types SET photos_r2_keys = v_keys || to_jsonb(p_key) WHERE id = p_room_type_id
  RETURNING photos_r2_keys INTO v_keys;
  RETURN v_keys;
END $$;

-- Returns TRUE when the key was on the room type (the caller then deletes the object).
CREATE OR REPLACE FUNCTION public.remove_room_photo(p_property_id UUID, p_key TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.room_types
     SET photos_r2_keys = (SELECT coalesce(jsonb_agg(k), '[]'::jsonb) FROM jsonb_array_elements(photos_r2_keys) k WHERE k <> to_jsonb(p_key))
   WHERE property_id = p_property_id AND photos_r2_keys ? p_key;
  RETURN FOUND;
END $$;

-- Public photo serving checks the key is really listed on one of the property's room types.
CREATE OR REPLACE FUNCTION public.is_public_room_photo(p_property_id UUID, p_key TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.room_types WHERE property_id = p_property_id AND photos_r2_keys ? p_key);
$$;

REVOKE ALL ON FUNCTION public.add_room_photo(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.remove_room_photo(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_public_room_photo(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_room_photo(UUID, UUID, TEXT), public.remove_room_photo(UUID, TEXT),
  public.is_public_room_photo(UUID, TEXT) TO service_role;
