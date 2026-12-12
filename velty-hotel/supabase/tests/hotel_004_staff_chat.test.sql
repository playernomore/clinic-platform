-- Tests for hotel_004_staff_chat.sql. Run with tests/run-local.sh.
\set ON_ERROR_STOP 1
SET search_path = hotel, pg_temp, extensions;

-- a001 frontdesk and a003 owner come from earlier test files; add housekeeping
-- (a004) and a member of another property (a005). a002 is not staff anywhere.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-00000000a001', 'desk@example.test'),
  ('00000000-0000-4000-8000-00000000a002', 'outsider@example.test'),
  ('00000000-0000-4000-8000-00000000a003', 'owner@example.test'),
  ('00000000-0000-4000-8000-00000000a004', 'maria.hk@example.test'),
  ('00000000-0000-4000-8000-00000000a005', 'other@example.test')
ON CONFLICT DO NOTHING;
INSERT INTO core.tenants (id, name) VALUES ('00000000-0000-4000-8000-00000000c002', 'Other tenant') ON CONFLICT (id) DO NOTHING;
INSERT INTO hotel.properties (id, tenant_id, slug, name) VALUES ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000c002', 'other-inn', 'Other Inn')
ON CONFLICT DO NOTHING;
INSERT INTO hotel.property_members (property_id, user_id, role) VALUES
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a001', 'frontdesk'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a003', 'owner'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a004', 'housekeeping'),
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000a005', 'owner')
ON CONFLICT DO NOTHING;

-- Default channels exist for seeded and newly inserted properties, once each.
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM hotel.chat_channels WHERE property_id = '00000000-0000-4000-8000-000000000001' AND kind = 'channel') = 4,
    'demo property has 4 default channels';
  ASSERT (SELECT count(*) FROM hotel.chat_channels WHERE property_id = '00000000-0000-4000-8000-000000000002' AND kind = 'channel') = 4,
    'new property gets default channels from the trigger';
END $$;

SET ROLE authenticated;

-- Housekeeping sees General, Housekeeping; not Front desk or Management.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a004', false);
DO $$
DECLARE v_names TEXT[];
BEGIN
  SELECT array_agg(name ORDER BY name) INTO v_names FROM hotel.chat_channels;
  ASSERT v_names = ARRAY['General', 'Housekeeping'], format('housekeeping channels: %s', v_names);
  ASSERT (SELECT count(*) FROM hotel.chat_overview('00000000-0000-4000-8000-000000000001')) = 2;
  BEGIN
    PERFORM hotel.chat_overview('00000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM hotel.create_chat_channel('00000000-0000-4000-8000-000000000001', 'Pool', NULL);
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO hotel.chat_messages (property_id, channel_id, sender_id, body)
    SELECT property_id, id, auth.uid(), 'direct insert' FROM hotel.chat_channels WHERE name = 'General';
    RAISE EXCEPTION 'expected RLS to block direct inserts';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- Front desk posts in Front desk; housekeeping can't post there.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', false);
DO $$
DECLARE v_desk UUID; v_general UUID; v_msg UUID;
BEGIN
  SELECT id INTO v_desk FROM hotel.chat_channels WHERE name = 'Front desk';
  SELECT id INTO v_general FROM hotel.chat_channels WHERE name = 'General';
  v_msg := hotel.send_chat_message(v_desk, '  Room 102 late checkout 1pm  ');
  ASSERT (SELECT body FROM hotel.chat_messages WHERE id = v_msg) = 'Room 102 late checkout 1pm', 'body trimmed';
  PERFORM hotel.send_chat_message(v_general, 'Water interruption 2-4pm today');
  BEGIN
    PERFORM hotel.send_chat_message(v_general, '   ');
    RAISE EXCEPTION 'expected invalid_message';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM hotel.send_chat_message(v_general, repeat('x', 4001));
    RAISE EXCEPTION 'expected invalid_message';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
END $$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a004', false);
DO $$
DECLARE v_desk UUID; v_general UUID; v_unread INT; v_msg UUID;
BEGIN
  -- Not visible, so look it up as the table owner would: by name through the overview it is absent.
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.chat_messages WHERE body LIKE 'Room 102%'), 'front desk message hidden';
  SELECT id INTO v_general FROM hotel.chat_channels WHERE name = 'General';
  SELECT unread INTO v_unread FROM hotel.chat_overview('00000000-0000-4000-8000-000000000001') WHERE channel_id = v_general;
  ASSERT v_unread = 1, format('unread = %s', v_unread);
  PERFORM hotel.mark_chat_read(v_general);
  SELECT unread INTO v_unread FROM hotel.chat_overview('00000000-0000-4000-8000-000000000001') WHERE channel_id = v_general;
  ASSERT v_unread = 0, 'read after mark_chat_read';

  -- Directory shows colleagues; display name falls back to the email's first part.
  ASSERT (SELECT display_name FROM hotel.chat_directory('00000000-0000-4000-8000-000000000001')
           WHERE user_id = '00000000-0000-4000-8000-00000000a004') = 'maria.hk';
  PERFORM hotel.set_my_display_name('00000000-0000-4000-8000-000000000001', '  Maria   Santos ');
  ASSERT (SELECT display_name FROM hotel.chat_directory('00000000-0000-4000-8000-000000000001')
           WHERE user_id = '00000000-0000-4000-8000-00000000a004') = 'Maria Santos';
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.chat_directory('00000000-0000-4000-8000-000000000001')
                      WHERE user_id = '00000000-0000-4000-8000-00000000a005'), 'other property staff not listed';

  -- Housekeeping can't delete someone else's message.
  SELECT id INTO v_msg FROM hotel.chat_messages WHERE body LIKE 'Water%';
  BEGIN
    PERFORM hotel.delete_chat_message(v_msg);
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Direct message with the front desk: one chat per pair, from either side.
  ASSERT hotel.open_direct_chat('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a001')
       = hotel.open_direct_chat('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a001');
  BEGIN
    PERFORM hotel.open_direct_chat('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a005');
    RAISE EXCEPTION 'expected not_staff';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  BEGIN
    PERFORM hotel.open_direct_chat('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a004');
    RAISE EXCEPTION 'expected not_staff for self';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  PERFORM hotel.send_chat_message(
    hotel.open_direct_chat('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a001'),
    'Villa A towels needed?');
END $$;

-- The owner sees every channel but not a DM between two other people.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a003', false);
DO $$
DECLARE v_id UUID; v_msg UUID;
BEGIN
  ASSERT (SELECT count(*) FROM hotel.chat_channels WHERE kind = 'channel') = 4;
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.chat_channels WHERE kind = 'direct'), 'others'' DMs are private';
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.chat_messages WHERE body LIKE 'Villa A%');

  v_id := hotel.create_chat_channel('00000000-0000-4000-8000-000000000001', ' Pool  &  Beach ', ARRAY['housekeeping']);
  ASSERT (SELECT name FROM hotel.chat_channels WHERE id = v_id) = 'Pool & Beach';
  ASSERT (SELECT allowed_roles FROM hotel.chat_channels WHERE id = v_id) = ARRAY['housekeeping', 'owner'], 'owner added';
  BEGIN
    PERFORM hotel.create_chat_channel('00000000-0000-4000-8000-000000000001', 'pool & beach', NULL);
    RAISE EXCEPTION 'expected channel_exists';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM hotel.create_chat_channel('00000000-0000-4000-8000-000000000001', 'Spa', ARRAY['guest']);
    RAISE EXCEPTION 'expected invalid_roles';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  -- Owners may remove any text message.
  SELECT id INTO v_msg FROM hotel.chat_messages WHERE body LIKE 'Water%';
  PERFORM hotel.delete_chat_message(v_msg);
  ASSERT (SELECT body IS NULL AND deleted_at IS NOT NULL FROM hotel.chat_messages WHERE id = v_msg);
END $$;

-- Not staff: sees nothing, can do nothing.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a002', false);
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.chat_channels);
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.chat_messages);
  BEGIN
    PERFORM hotel.send_chat_message((SELECT id FROM hotel.chat_channels LIMIT 1), 'hi');
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

RESET ROLE;

-- Files (service role path used by /api/staff-files).
DO $$
DECLARE
  v_pid CONSTANT UUID := '00000000-0000-4000-8000-000000000001';
  v_desk_user CONSTANT UUID := '00000000-0000-4000-8000-00000000a001';
  v_hk_user CONSTANT UUID := '00000000-0000-4000-8000-00000000a004';
  v_owner CONSTANT UUID := '00000000-0000-4000-8000-00000000a003';
  v_desk UUID; v_res JSONB; v_shared UUID; v_chat_file UUID; r RECORD;
BEGIN
  SELECT id INTO v_desk FROM hotel.chat_channels WHERE property_id = v_pid AND name = 'Front desk';

  -- Shared Files area: everyone at the property can open it.
  v_res := hotel.add_staff_file(v_pid, v_hk_user, NULL, format('properties/%s/staff-files/a.pdf', v_pid),
                                 'Linen inventory.pdf', 'application/pdf', 1200, NULL);
  v_shared := (v_res->>'file_id')::UUID;
  ASSERT v_res->>'message_id' IS NULL, 'shared file posts no message';
  ASSERT EXISTS (SELECT 1 FROM hotel.staff_file_for_user(v_shared, v_desk_user));
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.staff_file_for_user(v_shared, '00000000-0000-4000-8000-00000000a005')), 'other property';

  -- Chat file: posted as a message, visible only to people who see that chat.
  v_res := hotel.add_staff_file(v_pid, v_desk_user, v_desk, format('properties/%s/staff-files/b.jpg', v_pid),
                                 'aircon-102.jpg', 'image/jpeg', 3400, ' Aircon leaking ');
  v_chat_file := (v_res->>'file_id')::UUID;
  ASSERT (SELECT body FROM hotel.chat_messages WHERE id = (v_res->>'message_id')::UUID) = 'Aircon leaking';
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.staff_file_for_user(v_chat_file, v_hk_user)), 'housekeeping cannot open front desk file';

  BEGIN
    PERFORM hotel.add_staff_file(v_pid, v_hk_user, v_desk, format('properties/%s/staff-files/c.jpg', v_pid), 'x.jpg', 'image/jpeg', 1, NULL);
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM hotel.add_staff_file(v_pid, v_hk_user, NULL, 'properties/elsewhere/staff-files/c.jpg', 'x.jpg', 'image/jpeg', 1, NULL);
    RAISE EXCEPTION 'expected invalid_key';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  -- Removal: front desk can't remove housekeeping's upload; the owner can.
  BEGIN
    PERFORM hotel.remove_staff_file(v_shared, v_desk_user);
    RAISE EXCEPTION 'expected forbidden';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  SELECT * INTO r FROM hotel.remove_staff_file(v_shared, v_owner);
  ASSERT r.r2_key = format('properties/%s/staff-files/a.pdf', v_pid) AND r.size_bytes = 1200;
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.staff_file_for_user(v_shared, v_owner)), 'removed file is gone';

  -- Uploader removes their chat file; the message carrying it is marked deleted.
  PERFORM hotel.remove_staff_file(v_chat_file, v_desk_user);
  ASSERT (SELECT deleted_at IS NOT NULL AND body IS NULL FROM hotel.chat_messages WHERE file_id = v_chat_file);
  BEGIN
    PERFORM hotel.remove_staff_file(v_chat_file, v_desk_user);
    RAISE EXCEPTION 'expected not_found';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  RAISE NOTICE 'hotel_004_staff_chat tests: ok';
END $$;

-- Authenticated reads of staff_files follow chat visibility.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a003', false);
DO $$
DECLARE v_res JSONB;
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.staff_files), 'deleted files hidden';
END $$;
RESET ROLE;
DO $$ BEGIN
  PERFORM hotel.add_staff_file('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-00000000a001',
    (SELECT id FROM hotel.chat_channels WHERE property_id = '00000000-0000-4000-8000-000000000001' AND name = 'Front desk'),
    'properties/00000000-0000-4000-8000-000000000001/staff-files/d.jpg', 'd.jpg', 'image/jpeg', 10, NULL);
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a004', false);
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM hotel.staff_files WHERE file_name = 'd.jpg'), 'housekeeping cannot list front desk files';
END $$;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', false);
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM hotel.staff_files WHERE file_name = 'd.jpg'), 'front desk lists its own channel files';
END $$;
RESET ROLE;
