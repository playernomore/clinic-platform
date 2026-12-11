-- Tests for hotel_005_wifi.sql. Run with tests/run-local.sh.
\set ON_ERROR_STOP 1
SET search_path = hotel, pg_temp, extensions;

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-00000000a004', 'hk@example.test'),
  ('00000000-0000-4000-8000-00000000a003', 'owner@example.test')
ON CONFLICT DO NOTHING;
INSERT INTO hotel.property_members (property_id, user_id, role) VALUES
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a004', 'housekeeping'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a003', 'owner')
ON CONFLICT DO NOTHING;

-- Surnames.
DO $$ BEGIN
  ASSERT hotel.wifi_surname('Juan Dela Cruz') = 'delacruz', hotel.wifi_surname('Juan Dela Cruz');
  ASSERT hotel.wifi_surname('Maria de los Santos') = 'delossantos', hotel.wifi_surname('Maria de los Santos');
  ASSERT hotel.wifi_surname('Jose Rizal Jr.') = 'rizal';
  ASSERT hotel.wifi_surname('Santos, Ana Marie') = 'santos';
  ASSERT hotel.wifi_surname('Niño Peña') = 'pena';
  ASSERT hotel.wifi_surname('Ma. Clara Sta. Maria') = 'stamaria', hotel.wifi_surname('Ma. Clara Sta. Maria');
  ASSERT hotel.wifi_surname('Madonna') = 'madonna';
  ASSERT hotel.wifi_surname('  ') = 'guest';
  ASSERT hotel.wifi_random_password() ~ '^[a-km-np-z2-9]{8}$';
END $$;

DO $$
DECLARE
  v_pid CONSTANT UUID := '00000000-0000-4000-8000-000000000001';
  v_b1 UUID; v_b2 UUID; v_b3 UUID;
  v_login RECORD; v_guest RECORD; v_token TEXT; v_old_pw TEXT; v_new TEXT; v_key TEXT; v_n INT;
BEGIN
  DELETE FROM hotel.bookings WHERE property_id = v_pid AND guest_name LIKE 'WiFi Test %';
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true); -- frontdesk

  -- WiFi off: check-in issues nothing.
  v_b1 := (hotel.create_frontdesk_booking('00000000-0000-4000-8000-000000000201', manila_today(), manila_today() + 2,
           2, 0, 'WiFi Test Juan Santos', NULL)).id;
  PERFORM hotel.check_in_booking(v_b1);
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.wifi_logins WHERE booking_id = v_b1), 'no login while disabled';
  BEGIN
    PERFORM hotel.reissue_wifi_login(v_b1);
    RAISE EXCEPTION 'expected wifi_disabled';
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM = 'wifi_disabled', SQLERRM;
  END;

  INSERT INTO hotel.wifi_settings (property_id, enabled, network_name) VALUES (v_pid, TRUE, 'CasaAlon-Guest')
  ON CONFLICT (property_id) DO UPDATE SET enabled = TRUE, network_name = 'CasaAlon-Guest', guest_can_change = TRUE;

  -- Switched on mid-stay: the desk creates it.
  PERFORM hotel.reissue_wifi_login(v_b1);
  SELECT * INTO v_login FROM hotel.get_wifi_login(v_b1);
  ASSERT v_login.username = 'santos' AND v_login.network_name = 'CasaAlon-Guest' AND v_login.room_number = '101', v_login::text;
  ASSERT v_login.password ~ '^[a-z2-9]{8}$';

  -- Second Santos in another room gets the room number; check-in issues automatically.
  v_b2 := (hotel.create_frontdesk_booking('00000000-0000-4000-8000-000000000202', manila_today(), manila_today() + 1,
           2, 0, 'WiFi Test Pedro Santos', NULL)).id;
  PERFORM hotel.check_in_booking(v_b2);
  ASSERT (SELECT username FROM hotel.get_wifi_login(v_b2)) = 'santos102', (SELECT username FROM hotel.get_wifi_login(v_b2));

  -- Guest portal: token shows the login; guest sets and rolls passwords.
  v_token := v_login.guest_token;
  SELECT * INTO v_guest FROM hotel.guest_wifi_login(v_token);
  ASSERT FOUND AND v_guest.username = 'santos' AND v_guest.password = v_login.password;
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.guest_wifi_login(repeat('0', 48))), 'wrong token';
  v_new := hotel.guest_set_wifi_password(v_token, 'beach-2026');
  ASSERT v_new = 'beach-2026' AND (SELECT password FROM hotel.get_wifi_login(v_b1)) = 'beach-2026';
  BEGIN
    PERFORM hotel.guest_set_wifi_password(v_token, 'short');
    RAISE EXCEPTION 'expected weak_password';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  v_new := hotel.guest_set_wifi_password(v_token, NULL);
  ASSERT v_new ~ '^[a-z2-9]{8}$' AND v_new <> 'beach-2026';
  UPDATE hotel.wifi_settings SET guest_can_change = FALSE WHERE property_id = v_pid;
  BEGIN
    PERFORM hotel.guest_set_wifi_password(v_token, 'another-1');
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE hotel.wifi_settings SET guest_can_change = TRUE WHERE property_id = v_pid;

  -- Reissue: new password and the old guest link dies.
  v_old_pw := (SELECT password FROM hotel.get_wifi_login(v_b1));
  PERFORM hotel.reissue_wifi_login(v_b1);
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.guest_wifi_login(v_token)), 'old link dead after reissue';
  ASSERT (SELECT username FROM hotel.get_wifi_login(v_b1)) = 'santos', 'keeps the surname';

  -- Router feed: needs the key; lists both active logins.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true);
  BEGIN
    PERFORM hotel.rotate_wifi_router_key(v_pid);
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a003', true); -- owner
  v_key := hotel.rotate_wifi_router_key(v_pid);
  ASSERT v_key ~ '^vhr_[0-9a-f]{48}$';
  ASSERT NOT (SELECT last_seen_at IS NOT NULL FROM hotel.wifi_router_status(v_pid));
  BEGIN
    PERFORM * FROM hotel.wifi_router_feed(v_pid, 'vhr_wrong');
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  SELECT count(*) INTO v_n FROM hotel.wifi_router_feed(v_pid, v_key) f WHERE f.username IN ('santos', 'santos102');
  ASSERT v_n = 2, format('feed has %s', v_n);
  ASSERT (SELECT last_seen_at IS NOT NULL FROM hotel.wifi_router_status(v_pid));

  -- Check-out revokes: gone from the feed, the portal and the desk view.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true);
  PERFORM hotel.check_out_booking(v_b1, hotel.folio_balance(v_b1), 'cash', NULL, 'SI-W1');
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.wifi_router_feed(v_pid, v_key) f WHERE f.username = 'santos');
  ASSERT (SELECT username FROM hotel.get_wifi_login(v_b1)) IS NULL;

  -- Next guest named Santos in room 101 gets "santos" again with a new password.
  v_b3 := (hotel.create_frontdesk_booking('00000000-0000-4000-8000-000000000201', manila_today(), manila_today() + 1,
           1, 0, 'WiFi Test Liza Santos', NULL)).id;
  PERFORM hotel.check_in_booking(v_b3);
  SELECT * INTO v_login FROM hotel.get_wifi_login(v_b3);
  ASSERT v_login.username = 'santos' AND v_login.password <> v_old_pw, v_login::text;

  -- Housekeeping and outsiders never see passwords.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a004', true);
  BEGIN
    PERFORM * FROM hotel.get_wifi_login(v_b3);
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a002', true);
  BEGIN
    PERFORM * FROM hotel.get_wifi_login(v_b3);
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Clean up so other test files see the seed as it was.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true);
  PERFORM hotel.check_out_booking(v_b2, hotel.folio_balance(v_b2), 'cash', NULL, 'SI-W2');
  PERFORM hotel.check_out_booking(v_b3, hotel.folio_balance(v_b3), 'cash', NULL, 'SI-W3');
  RAISE NOTICE 'hotel_005_wifi tests: ok';
END $$;

-- Client roles can't read logins or router keys directly, and only owners /
-- managers see the settings.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a003', false);
DO $$ BEGIN
  BEGIN
    PERFORM 1 FROM hotel.wifi_logins LIMIT 1;
    -- run-local.sh grants table access like Supabase's defaults; RLS still hides every row.
    ASSERT NOT FOUND, 'owner reads no wifi_logins rows directly';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM hotel.wifi_router_keys LIMIT 1;
    ASSERT NOT FOUND, 'no router key rows';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM 1 FROM hotel.wifi_settings WHERE property_id = '00000000-0000-4000-8000-000000000001';
  ASSERT FOUND, 'owner sees settings';
END $$;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', false);
DO $$ BEGIN
  PERFORM 1 FROM hotel.wifi_settings;
  ASSERT NOT FOUND, 'front desk does not read settings directly';
  UPDATE hotel.wifi_settings SET enabled = FALSE;
  ASSERT NOT FOUND, 'front desk cannot change settings';
END $$;
RESET ROLE;
