-- =============================================================================
-- VELTY Hotel: per-stay guest WiFi logins.
-- Runs after hotel_003_setup.sql (file names sort in apply order).
--
-- Flow (modelled on how city hotels hand out WiFi at check-in):
--   * Check-In issues the stay a WiFi login: username = guest's surname
--     ("Juan dela Cruz" -> "delacruz"; a clash adds the room number), and a
--     random 8-character password. The front desk prints or reads it out, and
--     the guest gets a private link (/wifi?t=...) to see it on their phone.
--   * The guest controls it: show it, set their own password, or roll a new one.
--   * Check-Out, cancellation or the end of the stay kills it; the next guest
--     in the room gets a new login. Nothing carries over between stays.
--   * The router pulls the live list (GET /api/wifi/router-feed with the
--     property's router key) and adds / updates / removes hotspot users, so it
--     works behind the resort's NAT with no inbound port.
--
-- Storage: the router and the guest both need the password itself, so it can't
-- be hashed. wifi_logins has RLS on with no policies and no table grants:
-- only role-checked SECURITY DEFINER functions read it, housekeeping never sees
-- passwords, and the router key is stored only as a SHA-256 hash in its own
-- locked table.
-- Idempotent: safe to run twice.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hotel.wifi_settings (
  property_id UUID PRIMARY KEY REFERENCES hotel.properties(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  network_name TEXT CHECK (char_length(network_name) BETWEEN 1 AND 32),
  guest_can_change BOOLEAN NOT NULL DEFAULT TRUE,
  devices_per_room INT NOT NULL DEFAULT 3 CHECK (devices_per_room BETWEEN 1 AND 10),
  -- Hours the login keeps working after the check-out time if the desk forgets Check-Out.
  grace_hours INT NOT NULL DEFAULT 2 CHECK (grace_hours BETWEEN 0 AND 24),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The router's key, kept apart from the settings so no client role can read or set it.
CREATE TABLE IF NOT EXISTS hotel.wifi_router_keys (
  property_id UUID PRIMARY KEY REFERENCES hotel.properties(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS hotel.wifi_logins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL,
  booking_id UUID NOT NULL,
  username TEXT NOT NULL CHECK (username ~ '^[a-z0-9]{1,32}$'),
  password TEXT NOT NULL CHECK (password ~ '^[A-Za-z0-9!@#$%*._-]{8,32}$'),
  guest_token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  password_set_by TEXT NOT NULL DEFAULT 'system' CHECK (password_set_by IN ('system', 'guest', 'staff')),
  guest_changes INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  CONSTRAINT wifi_logins_booking_fk FOREIGN KEY (booking_id, property_id)
    REFERENCES hotel.bookings(id, property_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS wifi_logins_one_active_per_booking
  ON hotel.wifi_logins(booking_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS wifi_logins_active_username
  ON hotel.wifi_logins(property_id, username) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_wifi_logins_property ON hotel.wifi_logins(property_id, status);

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

-- WiFi username from a guest name: the surname, lower case, letters and digits
-- only. Handles "Surname, Given", Filipino / Spanish particles (dela Cruz,
-- de los Santos, San Juan, Sta. Maria) and Jr / Sr / II-IV suffixes.
CREATE OR REPLACE FUNCTION hotel.wifi_surname(p_name TEXT)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_name TEXT := lower(translate(btrim(coalesce(p_name, '')),
    'ÁÀÂÄÃÅáàâäãåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÖÕóòôöõÚÙÛÜúùûüÑñÇç',
    'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCc'));
  v_words TEXT[];
  v_out TEXT;
  v_i INT;
BEGIN
  IF position(',' IN v_name) > 0 THEN
    v_name := split_part(v_name, ',', 1);
    v_out := v_name;
  ELSE
    v_words := array_remove(regexp_split_to_array(regexp_replace(v_name, '[^a-z0-9 .-]', '', 'g'), '\s+'), '');
    WHILE coalesce(array_length(v_words, 1), 0) > 1
          AND rtrim(v_words[array_length(v_words, 1)], '.') IN ('jr', 'sr', 'ii', 'iii', 'iv') LOOP
      v_words := v_words[1:array_length(v_words, 1) - 1];
    END LOOP;
    v_i := coalesce(array_length(v_words, 1), 0);
    IF v_i = 0 THEN RETURN 'guest'; END IF;
    v_out := v_words[v_i];
    WHILE v_i > 2 AND rtrim(v_words[v_i - 1], '.') IN
          ('de', 'del', 'dela', 'delos', 'della', 'los', 'las', 'la', 'da', 'di', 'do', 'dos', 'das',
           'san', 'sta', 'sto', 'santa', 'santo', 'van', 'von', 'der', 'den', 'le', 'mac', 'mc', 'al', 'el', 'bin', 'binti') LOOP
      v_i := v_i - 1;
      v_out := v_words[v_i] || v_out;
    END LOOP;
  END IF;
  v_out := left(regexp_replace(v_out, '[^a-z0-9]', '', 'g'), 24);
  RETURN CASE WHEN v_out = '' THEN 'guest' ELSE v_out END;
END $$;

-- 8 characters, lower case and digits without look-alikes (no l, o, 0, 1):
-- easy to type on a phone, 40 bits, plenty for a login that dies at check-out.
CREATE OR REPLACE FUNCTION hotel.wifi_random_password()
RETURNS TEXT LANGUAGE sql VOLATILE AS $$
  SELECT string_agg(substr('abcdefghijkmnpqrstuvwxyz23456789', 1 + (get_byte(b, i) % 32), 1), '')
    FROM (SELECT extensions.gen_random_bytes(8) AS b) s, generate_series(0, 7) AS i;
$$;

-- When the stay's WiFi stops: check-out date at the property's check-out time
-- (Manila) plus the grace hours.
CREATE OR REPLACE FUNCTION hotel.wifi_valid_until(p_booking_id UUID)
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
  SELECT ((b.check_out_date + coalesce(p.check_out_time, '12:00'::time)) AT TIME ZONE 'Asia/Manila')
         + make_interval(hours => coalesce(s.grace_hours, 2))
    FROM hotel.bookings b
    JOIN hotel.properties p ON p.id = b.property_id
    LEFT JOIN hotel.wifi_settings s ON s.property_id = b.property_id
   WHERE b.id = p_booking_id;
$$;

-- Issues (or re-issues) the stay's login. Internal: callers check roles.
CREATE OR REPLACE FUNCTION hotel.wifi_issue_login(p_booking_id UUID)
RETURNS hotel.wifi_logins LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_booking hotel.bookings;
  v_room TEXT;
  v_base TEXT;
  v_username TEXT;
  v_row hotel.wifi_logins;
  v_n INT := 1;
BEGIN
  SELECT * INTO v_booking FROM hotel.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'booking_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_booking.status <> 'checked_in' THEN RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001'; END IF;
  -- One login per property-and-name at a time: serialise issuing per property.
  PERFORM pg_advisory_xact_lock(hashtextextended('velty_wifi:' || v_booking.property_id::text, 0));
  UPDATE hotel.wifi_logins SET status = 'revoked', revoked_at = now()
   WHERE booking_id = p_booking_id AND status = 'active';
  SELECT lower(regexp_replace(room_number, '[^A-Za-z0-9]', '', 'g')) INTO v_room
    FROM hotel.rooms WHERE id = v_booking.room_id;
  v_base := hotel.wifi_surname(v_booking.guest_name);
  v_username := v_base;
  WHILE EXISTS (SELECT 1 FROM hotel.wifi_logins
                 WHERE property_id = v_booking.property_id AND username = v_username AND status = 'active') LOOP
    -- Two Santoses at once: santos, then santos102, then santos102b, ...
    v_username := left(v_base || coalesce(v_room, ''), 30)
                  || CASE WHEN v_n = 1 THEN '' ELSE chr(96 + v_n) END;
    v_n := v_n + 1;
    IF v_n > 26 THEN v_username := left(v_base, 20) || substr(md5(random()::text), 1, 6); END IF;
  END LOOP;
  INSERT INTO hotel.wifi_logins (property_id, booking_id, username, password, guest_token)
  VALUES (v_booking.property_id, p_booking_id, v_username, hotel.wifi_random_password(),
          encode(extensions.gen_random_bytes(24), 'hex'))
  RETURNING * INTO v_row;
  RETURN v_row;
END $$;

-- -----------------------------------------------------------------------------
-- Lifecycle: Check-In issues, leaving checked_in (Check-Out, any path) revokes.
-- A trigger so every path (RPCs today, anything added later) behaves the same.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION hotel.wifi_on_booking_status()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
BEGIN
  IF NEW.status = 'checked_in' AND OLD.status IS DISTINCT FROM 'checked_in'
     AND EXISTS (SELECT 1 FROM hotel.wifi_settings WHERE property_id = NEW.property_id AND enabled) THEN
    PERFORM hotel.wifi_issue_login(NEW.id);
  ELSIF OLD.status = 'checked_in' AND NEW.status IS DISTINCT FROM 'checked_in' THEN
    UPDATE hotel.wifi_logins SET status = 'revoked', revoked_at = now()
     WHERE booking_id = NEW.id AND status = 'active';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_bookings_wifi ON hotel.bookings;
CREATE TRIGGER trg_bookings_wifi AFTER UPDATE OF status ON hotel.bookings
  FOR EACH ROW EXECUTE FUNCTION hotel.wifi_on_booking_status();

-- -----------------------------------------------------------------------------
-- Front desk (owner, manager, frontdesk; never housekeeping)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION hotel.get_wifi_login(p_booking_id UUID)
RETURNS TABLE (
  username TEXT, password TEXT, guest_token TEXT, network_name TEXT, room_number TEXT,
  valid_until TIMESTAMPTZ, password_set_by TEXT, password_changed_at TIMESTAMPTZ, enabled BOOLEAN
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_property UUID;
BEGIN
  SELECT property_id INTO v_property FROM hotel.bookings WHERE id = p_booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'booking_not_found' USING ERRCODE = 'P0002'; END IF;
  PERFORM hotel.vh_guard(v_property, ARRAY['owner', 'manager', 'frontdesk']);
  RETURN QUERY
  SELECT w.username, w.password, w.guest_token, s.network_name, r.room_number,
         hotel.wifi_valid_until(b.id), w.password_set_by, w.password_changed_at, coalesce(s.enabled, FALSE)
    FROM hotel.bookings b
    LEFT JOIN hotel.rooms r ON r.id = b.room_id
    LEFT JOIN hotel.wifi_settings s ON s.property_id = b.property_id
    LEFT JOIN hotel.wifi_logins w ON w.booking_id = b.id AND w.status = 'active'
   WHERE b.id = p_booking_id;
END $$;

-- Creates the login if there is none (WiFi switched on mid-stay), or a fresh
-- login with a new password and a new guest link (lost slip, shared password).
CREATE OR REPLACE FUNCTION hotel.reissue_wifi_login(p_booking_id UUID)
RETURNS VOID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_booking hotel.bookings := hotel.vh_load_booking(p_booking_id, ARRAY['owner', 'manager', 'frontdesk']);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM hotel.wifi_settings WHERE property_id = v_booking.property_id AND enabled) THEN
    RAISE EXCEPTION 'wifi_disabled' USING ERRCODE = 'P0001';
  END IF;
  PERFORM hotel.wifi_issue_login(p_booking_id);
END $$;

-- Owners and managers: issue a new router key. Returned once; only its hash is kept.
CREATE OR REPLACE FUNCTION hotel.rotate_wifi_router_key(p_property_id UUID)
RETURNS TEXT LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_key TEXT := 'vhr_' || encode(extensions.gen_random_bytes(24), 'hex');
BEGIN
  PERFORM hotel.vh_guard(p_property_id, ARRAY['owner', 'manager']);
  INSERT INTO hotel.wifi_router_keys (property_id, key_hash)
  VALUES (p_property_id, encode(extensions.digest(v_key, 'sha256'), 'hex'))
  ON CONFLICT (property_id) DO UPDATE SET key_hash = EXCLUDED.key_hash, created_at = now(), last_seen_at = NULL;
  RETURN v_key;
END $$;

-- Owners and managers: whether a router key exists and when the router last pulled the list.
CREATE OR REPLACE FUNCTION hotel.wifi_router_status(p_property_id UUID)
RETURNS TABLE (has_key BOOLEAN, key_created_at TIMESTAMPTZ, last_seen_at TIMESTAMPTZ)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
BEGIN
  PERFORM hotel.vh_guard(p_property_id, ARRAY['owner', 'manager']);
  RETURN QUERY SELECT k.key_hash IS NOT NULL, k.created_at, k.last_seen_at
    FROM (SELECT 1) one LEFT JOIN hotel.wifi_router_keys k ON k.property_id = p_property_id;
END $$;

-- -----------------------------------------------------------------------------
-- Guest portal (service role: the Pages Function passes the link's token)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION hotel.guest_wifi_login(p_token TEXT)
RETURNS TABLE (
  property_id UUID, property_name TEXT, network_name TEXT, room_number TEXT, guest_name TEXT,
  username TEXT, password TEXT, valid_until TIMESTAMPTZ, guest_can_change BOOLEAN, devices_per_room INT
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
  SELECT b.property_id, p.name, s.network_name, r.room_number, b.guest_name,
         w.username, w.password, hotel.wifi_valid_until(b.id), s.guest_can_change, s.devices_per_room
    FROM hotel.wifi_logins w
    JOIN hotel.bookings b ON b.id = w.booking_id
    JOIN hotel.properties p ON p.id = b.property_id
    JOIN hotel.wifi_settings s ON s.property_id = b.property_id AND s.enabled
    LEFT JOIN hotel.rooms r ON r.id = b.room_id
   WHERE p_token IS NOT NULL AND char_length(p_token) = 48 AND w.guest_token = p_token
     AND w.status = 'active' AND b.status = 'checked_in' AND now() < hotel.wifi_valid_until(b.id);
$$;

-- The guest sets their own password, or (p_password NULL) rolls a new random one.
CREATE OR REPLACE FUNCTION hotel.guest_set_wifi_password(p_token TEXT, p_password TEXT)
RETURNS TEXT LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE
  v_login hotel.wifi_logins;
  v_info RECORD;
  v_new TEXT := coalesce(p_password, hotel.wifi_random_password());
BEGIN
  SELECT * INTO v_info FROM hotel.guest_wifi_login(p_token);
  IF NOT FOUND THEN RAISE EXCEPTION 'wifi_link_expired' USING ERRCODE = 'P0002'; END IF;
  IF NOT v_info.guest_can_change THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_login FROM hotel.wifi_logins WHERE guest_token = p_token FOR UPDATE;
  IF v_login.guest_changes >= 20 THEN RAISE EXCEPTION 'too_many_changes' USING ERRCODE = 'P0001'; END IF;
  IF v_new !~ '^[A-Za-z0-9!@#$%*._-]{8,32}$' THEN RAISE EXCEPTION 'weak_password' USING ERRCODE = '22023'; END IF;
  UPDATE hotel.wifi_logins
     SET password = v_new, password_set_by = 'guest', password_changed_at = now(), guest_changes = guest_changes + 1
   WHERE id = v_login.id;
  RETURN v_new;
END $$;

-- -----------------------------------------------------------------------------
-- Router feed (service role: the Pages Function passes the router's key)
-- Every login that should work right now. The router makes its user list match
-- it: add new names, update changed passwords, remove anyone not listed.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION hotel.wifi_router_feed(p_property_id UUID, p_key TEXT)
RETURNS TABLE (username TEXT, password TEXT, room_number TEXT, valid_until TIMESTAMPTZ, devices INT)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = hotel, pg_temp AS $$
DECLARE v_settings hotel.wifi_settings;
BEGIN
  UPDATE hotel.wifi_router_keys k SET last_seen_at = now()
   WHERE k.property_id = p_property_id AND p_key IS NOT NULL
     AND k.key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  IF NOT FOUND THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_settings FROM hotel.wifi_settings s WHERE s.property_id = p_property_id;
  IF NOT FOUND OR NOT v_settings.enabled THEN RETURN; END IF;
  RETURN QUERY
  SELECT w.username, w.password, r.room_number, hotel.wifi_valid_until(b.id), v_settings.devices_per_room
    FROM hotel.wifi_logins w
    JOIN hotel.bookings b ON b.id = w.booking_id AND b.status = 'checked_in'
    LEFT JOIN hotel.rooms r ON r.id = b.room_id
   WHERE w.property_id = p_property_id AND w.status = 'active' AND now() < hotel.wifi_valid_until(b.id)
   ORDER BY r.room_number, w.username;
END $$;

-- -----------------------------------------------------------------------------
-- Privileges and RLS
-- -----------------------------------------------------------------------------
-- wifi_logins and wifi_router_keys: RLS on, no policies, no grants: functions only.
REVOKE ALL ON hotel.wifi_logins, hotel.wifi_router_keys FROM PUBLIC, anon, authenticated;
REVOKE ALL ON hotel.wifi_settings FROM PUBLIC, anon;
ALTER TABLE hotel.wifi_logins ENABLE ROW LEVEL SECURITY;
ALTER TABLE hotel.wifi_router_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE hotel.wifi_settings ENABLE ROW LEVEL SECURITY;

-- Settings: owners and managers read and change them; front desk gets the
-- network name through get_wifi_login().
GRANT SELECT, INSERT, UPDATE ON hotel.wifi_settings TO authenticated;
DROP POLICY IF EXISTS wifi_settings_manager_select ON hotel.wifi_settings;
CREATE POLICY wifi_settings_manager_select ON hotel.wifi_settings FOR SELECT TO authenticated
  USING (hotel.property_role(property_id) IN ('owner', 'manager'));
DROP POLICY IF EXISTS wifi_settings_manager_insert ON hotel.wifi_settings;
CREATE POLICY wifi_settings_manager_insert ON hotel.wifi_settings FOR INSERT TO authenticated
  WITH CHECK (hotel.property_role(property_id) IN ('owner', 'manager'));
DROP POLICY IF EXISTS wifi_settings_manager_update ON hotel.wifi_settings;
CREATE POLICY wifi_settings_manager_update ON hotel.wifi_settings FOR UPDATE TO authenticated
  USING (hotel.property_role(property_id) IN ('owner', 'manager'))
  WITH CHECK (hotel.property_role(property_id) IN ('owner', 'manager'));

REVOKE ALL ON FUNCTION hotel.wifi_surname(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.wifi_random_password() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.wifi_valid_until(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.wifi_issue_login(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.wifi_on_booking_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.get_wifi_login(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.reissue_wifi_login(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.rotate_wifi_router_key(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.wifi_router_status(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION hotel.guest_wifi_login(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.guest_set_wifi_password(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION hotel.wifi_router_feed(UUID, TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION hotel.wifi_surname(TEXT), hotel.get_wifi_login(UUID),
  hotel.reissue_wifi_login(UUID), hotel.rotate_wifi_router_key(UUID), hotel.wifi_router_status(UUID)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION hotel.guest_wifi_login(TEXT), hotel.guest_set_wifi_password(TEXT, TEXT),
  hotel.wifi_router_feed(UUID, TEXT)
  TO service_role;
