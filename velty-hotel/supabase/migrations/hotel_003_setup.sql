-- =============================================================================
-- VELTY Hotel: room setup limits and iCal export links.
-- Runs after hotel_002_ota_sync_dot.sql (file names sort in apply order).
--
--   * rooms: a tenant can't have more rooms than its package allows
--     (hotel.entitlements(): 8 / 25 / 75, +10 per Extra Rooms add-on),
--     counted across all its properties, whoever inserts them.
--   * rotate_ical_export_token(): owners / managers issue a new export link
--     when an old one leaked; the old link stops working at once.
--   * Guest ID photo uploads were removed (2026-12-11 spec: SC/PWD logging is
--     name, ID type and ID number only).
-- Idempotent: safe to run twice.
-- =============================================================================

CREATE OR REPLACE FUNCTION hotel.enforce_max_rooms()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_tenant UUID; v_max INT; v_count INT;
BEGIN
  SELECT tenant_id INTO v_tenant FROM hotel.properties WHERE id = NEW.property_id;
  -- Serialise concurrent inserts for one tenant so the count is exact.
  PERFORM pg_advisory_xact_lock(hashtextextended('velty_rooms:' || v_tenant::text, 0));
  v_max := (hotel.entitlements(v_tenant) ->> 'max_rooms')::int;
  SELECT count(*) INTO v_count FROM hotel.rooms r JOIN hotel.properties p ON p.id = r.property_id
   WHERE p.tenant_id = v_tenant;
  IF v_count >= v_max THEN
    RAISE EXCEPTION 'room_limit_reached' USING ERRCODE = 'P0001', DETAIL = format('max_rooms = %s', v_max);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_rooms_max ON hotel.rooms;
CREATE TRIGGER trg_rooms_max BEFORE INSERT ON hotel.rooms
  FOR EACH ROW EXECUTE FUNCTION hotel.enforce_max_rooms();

CREATE OR REPLACE FUNCTION hotel.rotate_ical_export_token(p_room_type_id UUID)
RETURNS TEXT LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_property UUID; v_token TEXT := encode(extensions.gen_random_bytes(24), 'hex');
BEGIN
  SELECT property_id INTO v_property FROM hotel.room_types WHERE id = p_room_type_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'room_type_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM hotel.vh_guard(v_property, ARRAY['owner', 'manager']);
  UPDATE hotel.room_types SET ical_export_token = v_token WHERE id = p_room_type_id;
  RETURN v_token;
END $$;

REVOKE ALL ON FUNCTION hotel.enforce_max_rooms() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.rotate_ical_export_token(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION hotel.rotate_ical_export_token(UUID) TO authenticated, service_role;
DROP FUNCTION IF EXISTS hotel.attach_guest_id(UUID, UUID, TEXT);

-- -----------------------------------------------------------------------------
-- Room photos (room_types.photos_r2_keys), service role only: the Pages
-- Function has checked the staff role and stored the image in R2.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION hotel.add_room_photo(p_room_type_id UUID, p_property_id UUID, p_key TEXT)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_keys JSONB;
BEGIN
  SELECT coalesce(photos_r2_keys, '[]'::jsonb) INTO v_keys FROM hotel.room_types
   WHERE id = p_room_type_id AND property_id = p_property_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'room_type_not_found' USING ERRCODE = 'P0002'; END IF;
  IF p_key IS NULL OR p_key NOT LIKE 'properties/' || p_property_id::text || '/photos/%' THEN
    RAISE EXCEPTION 'invalid_key' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(v_keys) >= 8 THEN RAISE EXCEPTION 'photo_limit_reached' USING ERRCODE = 'P0001'; END IF;
  UPDATE hotel.room_types SET photos_r2_keys = v_keys || to_jsonb(p_key) WHERE id = p_room_type_id
  RETURNING photos_r2_keys INTO v_keys;
  RETURN v_keys;
END $$;

-- Returns TRUE when the key was on the room type (the caller then deletes the object).
CREATE OR REPLACE FUNCTION hotel.remove_room_photo(p_property_id UUID, p_key TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
BEGIN
  UPDATE hotel.room_types
     SET photos_r2_keys = (SELECT coalesce(jsonb_agg(k), '[]'::jsonb) FROM jsonb_array_elements(photos_r2_keys) k WHERE k <> to_jsonb(p_key))
   WHERE property_id = p_property_id AND photos_r2_keys ? p_key;
  RETURN FOUND;
END $$;

-- Public photo serving checks the key is really listed on one of the property's room types.
CREATE OR REPLACE FUNCTION hotel.is_public_room_photo(p_property_id UUID, p_key TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM hotel.room_types WHERE property_id = p_property_id AND photos_r2_keys ? p_key);
$$;

REVOKE ALL ON FUNCTION hotel.add_room_photo(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.remove_room_photo(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.is_public_room_photo(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hotel.add_room_photo(UUID, UUID, TEXT), hotel.remove_room_photo(UUID, TEXT),
  hotel.is_public_room_photo(UUID, TEXT) TO service_role;
