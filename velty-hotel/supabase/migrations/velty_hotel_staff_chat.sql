-- =============================================================================
-- VELTY Hotel: staff chat and file sharing (internal only, never guest-facing).
-- Runs after velty_hotel_setup_guest_ids.sql (file names sort in apply order).
--
--   * chat_channels: department channels per property (General, Front desk,
--     Housekeeping, Management by default; owners / managers add more) and
--     one-to-one direct messages. A channel can be limited to some roles.
--   * chat_messages: text and/or one shared file. Sent through RPCs that check
--     the sender may see the channel; RLS limits reads the same way, which also
--     filters the Realtime feed.
--   * staff_files: files in R2 under properties/<id>/staff-files/. A file either
--     belongs to a chat (visible to whoever can see that chat) or to the shared
--     Files area (channel_id NULL, visible to all staff of the property). Rows
--     are written only by the service role after the Pages Function stored the
--     object and charged it to the property's storage quota.
--   * chat_reads: last-read time per person per chat, for unread badges.
--   * property_members.display_name: the name colleagues see in chat.
-- Idempotent: safe to run twice.
-- =============================================================================

ALTER TABLE public.property_members ADD COLUMN IF NOT EXISTS display_name TEXT
  CHECK (display_name IS NULL OR char_length(display_name) BETWEEN 1 AND 60);

CREATE TABLE IF NOT EXISTS public.chat_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('channel', 'direct')),
  name TEXT,
  -- NULL: every staff role. Otherwise only these roles see the channel.
  allowed_roles TEXT[],
  -- Direct messages: the two people, sorted, so a pair has one chat.
  dm_user_ids UUID[],
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chat_channels_shape CHECK (
    (kind = 'channel' AND name IS NOT NULL AND char_length(name) BETWEEN 1 AND 40 AND dm_user_ids IS NULL
      AND (allowed_roles IS NULL OR (cardinality(allowed_roles) >= 1
           AND allowed_roles <@ ARRAY['owner', 'manager', 'frontdesk', 'housekeeping']::TEXT[])))
    OR
    (kind = 'direct' AND name IS NULL AND allowed_roles IS NULL AND cardinality(dm_user_ids) = 2
      AND dm_user_ids[1] < dm_user_ids[2])
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_channel_name ON public.chat_channels(property_id, lower(name)) WHERE kind = 'channel';
CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_direct_pair ON public.chat_channels(property_id, dm_user_ids) WHERE kind = 'direct';

CREATE TABLE IF NOT EXISTS public.staff_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  channel_id UUID REFERENCES public.chat_channels(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 200),
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_staff_files_property ON public.staff_files(property_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_staff_files_channel ON public.staff_files(channel_id) WHERE channel_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES public.chat_channels(id) ON DELETE CASCADE,
  sender_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  body TEXT CHECK (body IS NULL OR char_length(body) BETWEEN 1 AND 4000),
  file_id UUID REFERENCES public.staff_files(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT chat_messages_content CHECK (body IS NOT NULL OR file_id IS NOT NULL OR deleted_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_channel ON public.chat_messages(channel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_property ON public.chat_messages(property_id);

CREATE TABLE IF NOT EXISTS public.chat_reads (
  channel_id UUID NOT NULL REFERENCES public.chat_channels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (channel_id, user_id)
);

-- -----------------------------------------------------------------------------
-- Access helpers
-- -----------------------------------------------------------------------------
-- Internal: may this person see this chat? (Service-role RPCs pass the user.)
CREATE OR REPLACE FUNCTION public.vh_chat_access(p_channel_id UUID, p_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.chat_channels c
    JOIN public.property_members m ON m.property_id = c.property_id AND m.user_id = p_user_id AND m.is_active
    WHERE c.id = p_channel_id
      AND ((c.kind = 'channel' AND (c.allowed_roles IS NULL OR m.role = ANY (c.allowed_roles)))
        OR (c.kind = 'direct' AND p_user_id = ANY (c.dm_user_ids)))
  );
$$;

-- For RLS: the signed-in person only.
CREATE OR REPLACE FUNCTION public.can_access_chat_channel(p_channel_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND public.vh_chat_access(p_channel_id, auth.uid());
$$;

-- Default department channels for one property.
CREATE OR REPLACE FUNCTION public.vh_chat_default_channels(p_property_id UUID)
RETURNS VOID LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.chat_channels (property_id, kind, name, allowed_roles)
  VALUES (p_property_id, 'channel', 'General', NULL),
         (p_property_id, 'channel', 'Front desk', ARRAY['owner', 'manager', 'frontdesk']),
         (p_property_id, 'channel', 'Housekeeping', NULL),
         (p_property_id, 'channel', 'Management', ARRAY['owner', 'manager'])
  ON CONFLICT (property_id, lower(name)) WHERE kind = 'channel' DO NOTHING;
$$;

CREATE OR REPLACE FUNCTION public.trg_properties_chat_defaults()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.vh_chat_default_channels(NEW.id);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_properties_chat_defaults ON public.properties;
CREATE TRIGGER trg_properties_chat_defaults AFTER INSERT ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.trg_properties_chat_defaults();

-- Existing properties get their channels too.
DO $$
DECLARE v_id UUID;
BEGIN
  FOR v_id IN SELECT id FROM public.properties LOOP
    PERFORM public.vh_chat_default_channels(v_id);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- RLS: read-only for staff; every write goes through the RPCs below.
-- -----------------------------------------------------------------------------
ALTER TABLE public.chat_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chat_channels_select ON public.chat_channels;
CREATE POLICY chat_channels_select ON public.chat_channels FOR SELECT TO authenticated
  USING (public.can_access_chat_channel(id));

DROP POLICY IF EXISTS chat_messages_select ON public.chat_messages;
CREATE POLICY chat_messages_select ON public.chat_messages FOR SELECT TO authenticated
  USING (public.can_access_chat_channel(channel_id));

DROP POLICY IF EXISTS staff_files_select ON public.staff_files;
CREATE POLICY staff_files_select ON public.staff_files FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND public.is_property_member(property_id)
         AND (channel_id IS NULL OR public.can_access_chat_channel(channel_id)));

DROP POLICY IF EXISTS chat_reads_select ON public.chat_reads;
CREATE POLICY chat_reads_select ON public.chat_reads FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- -----------------------------------------------------------------------------
-- Staff RPCs (signed-in staff; each checks membership itself)
-- -----------------------------------------------------------------------------

-- Chat list for the sidebar, with unread counts for the caller.
CREATE OR REPLACE FUNCTION public.chat_overview(p_property_id UUID)
RETURNS TABLE (channel_id UUID, kind TEXT, name TEXT, allowed_roles TEXT[], dm_user_ids UUID[],
               last_message_at TIMESTAMPTZ, unread INT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.vh_guard(p_property_id);
  RETURN QUERY
  SELECT c.id, c.kind, c.name, c.allowed_roles, c.dm_user_ids, c.last_message_at,
         (SELECT count(*)::INT FROM public.chat_messages msg
           WHERE msg.channel_id = c.id AND msg.deleted_at IS NULL
             AND msg.sender_id IS DISTINCT FROM auth.uid()
             AND msg.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz))
    FROM public.chat_channels c
    LEFT JOIN public.chat_reads r ON r.channel_id = c.id AND r.user_id = auth.uid()
   WHERE c.property_id = p_property_id AND public.vh_chat_access(c.id, auth.uid())
   ORDER BY c.kind, CASE WHEN c.kind = 'channel' THEN lower(c.name) END, c.last_message_at DESC;
END $$;

-- Colleagues the caller can message, with the name to show.
CREATE OR REPLACE FUNCTION public.chat_directory(p_property_id UUID)
RETURNS TABLE (user_id UUID, role TEXT, display_name TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.vh_guard(p_property_id);
  RETURN QUERY
  SELECT m.user_id, m.role, coalesce(m.display_name, nullif(split_part(u.email, '@', 1), ''), 'Staff')
    FROM public.property_members m
    LEFT JOIN auth.users u ON u.id = m.user_id
   WHERE m.property_id = p_property_id AND m.is_active
   ORDER BY 3;
END $$;

CREATE OR REPLACE FUNCTION public.set_my_display_name(p_property_id UUID, p_name TEXT)
RETURNS VOID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_name TEXT := nullif(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), '');
BEGIN
  PERFORM public.vh_guard(p_property_id);
  IF v_name IS NOT NULL AND char_length(v_name) > 60 THEN RAISE EXCEPTION 'invalid_name' USING ERRCODE = '22023'; END IF;
  UPDATE public.property_members SET display_name = v_name
   WHERE property_id = p_property_id AND user_id = auth.uid();
END $$;

-- Owners and managers add channels, optionally limited to some roles.
CREATE OR REPLACE FUNCTION public.create_chat_channel(p_property_id UUID, p_name TEXT, p_roles TEXT[] DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name TEXT := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_roles TEXT[];
  v_id UUID;
BEGIN
  PERFORM public.vh_guard(p_property_id, ARRAY['owner', 'manager']);
  IF char_length(v_name) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'invalid_name' USING ERRCODE = '22023'; END IF;
  IF p_roles IS NOT NULL AND cardinality(p_roles) > 0 THEN
    SELECT array_agg(DISTINCT r ORDER BY r) INTO v_roles FROM unnest(p_roles) r;
    IF NOT v_roles <@ ARRAY['owner', 'manager', 'frontdesk', 'housekeeping']::TEXT[] THEN
      RAISE EXCEPTION 'invalid_roles' USING ERRCODE = '22023';
    END IF;
    -- Owners always see every channel.
    IF NOT 'owner' = ANY (v_roles) THEN v_roles := v_roles || 'owner'::TEXT; END IF;
  END IF;
  INSERT INTO public.chat_channels (property_id, kind, name, allowed_roles, created_by)
  VALUES (p_property_id, 'channel', v_name, v_roles, auth.uid())
  ON CONFLICT (property_id, lower(name)) WHERE kind = 'channel' DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'channel_exists' USING ERRCODE = '23505'; END IF;
  RETURN v_id;
END $$;

-- Opens (creating once) the direct chat between the caller and a colleague.
CREATE OR REPLACE FUNCTION public.open_direct_chat(p_property_id UUID, p_other_user_id UUID)
RETURNS UUID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_pair UUID[]; v_id UUID;
BEGIN
  PERFORM public.vh_guard(p_property_id);
  IF p_other_user_id IS NULL OR p_other_user_id = auth.uid() OR NOT EXISTS (
    SELECT 1 FROM public.property_members
     WHERE property_id = p_property_id AND user_id = p_other_user_id AND is_active
  ) THEN
    RAISE EXCEPTION 'not_staff' USING ERRCODE = 'P0002';
  END IF;
  v_pair := ARRAY[least(auth.uid(), p_other_user_id), greatest(auth.uid(), p_other_user_id)];
  INSERT INTO public.chat_channels (property_id, kind, dm_user_ids, created_by)
  VALUES (p_property_id, 'direct', v_pair, auth.uid())
  ON CONFLICT (property_id, dm_user_ids) WHERE kind = 'direct' DO NOTHING;
  SELECT id INTO v_id FROM public.chat_channels
   WHERE property_id = p_property_id AND kind = 'direct' AND dm_user_ids = v_pair;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.send_chat_message(p_channel_id UUID, p_body TEXT)
RETURNS UUID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_body TEXT := btrim(coalesce(p_body, '')); v_property UUID; v_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT public.vh_chat_access(p_channel_id, auth.uid()) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_body) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'invalid_message' USING ERRCODE = '22023'; END IF;
  SELECT property_id INTO v_property FROM public.chat_channels WHERE id = p_channel_id;
  INSERT INTO public.chat_messages (property_id, channel_id, sender_id, body)
  VALUES (v_property, p_channel_id, auth.uid(), v_body) RETURNING id INTO v_id;
  UPDATE public.chat_channels SET last_message_at = now() WHERE id = p_channel_id;
  INSERT INTO public.chat_reads (channel_id, user_id, last_read_at) VALUES (p_channel_id, auth.uid(), now())
  ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_at = EXCLUDED.last_read_at;
  RETURN v_id;
END $$;

-- The sender, or an owner / manager, removes a text message. (A file message
-- is removed with its file, through DELETE /api/staff-files.)
CREATE OR REPLACE FUNCTION public.delete_chat_message(p_message_id UUID)
RETURNS VOID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_msg public.chat_messages;
BEGIN
  SELECT * INTO v_msg FROM public.chat_messages WHERE id = p_message_id FOR UPDATE;
  IF NOT FOUND OR NOT public.vh_chat_access(v_msg.channel_id, auth.uid()) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_msg.sender_id IS DISTINCT FROM auth.uid()
     AND coalesce(public.property_role(v_msg.property_id), '') NOT IN ('owner', 'manager') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_msg.file_id IS NOT NULL THEN RAISE EXCEPTION 'use_file_delete' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.chat_messages SET body = NULL, deleted_at = now() WHERE id = p_message_id AND deleted_at IS NULL;
END $$;

CREATE OR REPLACE FUNCTION public.mark_chat_read(p_channel_id UUID)
RETURNS VOID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.vh_chat_access(p_channel_id, auth.uid()) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.chat_reads (channel_id, user_id, last_read_at) VALUES (p_channel_id, auth.uid(), now())
  ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_at = EXCLUDED.last_read_at;
END $$;

-- -----------------------------------------------------------------------------
-- Service-role RPCs (the Pages Function checked the token and handles R2)
-- -----------------------------------------------------------------------------

-- Records an uploaded file; with a chat, also posts it there (with an optional caption).
CREATE OR REPLACE FUNCTION public.add_staff_file(
  p_property_id UUID, p_user_id UUID, p_channel_id UUID, p_key TEXT,
  p_file_name TEXT, p_mime_type TEXT, p_size_bytes BIGINT, p_caption TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_file UUID; v_msg UUID; v_caption TEXT := nullif(btrim(coalesce(p_caption, '')), '');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.property_members
                  WHERE property_id = p_property_id AND user_id = p_user_id AND is_active) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_channel_id IS NOT NULL AND NOT (
    public.vh_chat_access(p_channel_id, p_user_id)
    AND EXISTS (SELECT 1 FROM public.chat_channels WHERE id = p_channel_id AND property_id = p_property_id)
  ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_key IS NULL OR p_key NOT LIKE 'properties/' || p_property_id::text || '/staff-files/%' THEN
    RAISE EXCEPTION 'invalid_key' USING ERRCODE = '22023';
  END IF;
  IF v_caption IS NOT NULL AND char_length(v_caption) > 4000 THEN RAISE EXCEPTION 'invalid_message' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.staff_files (property_id, channel_id, r2_key, file_name, mime_type, size_bytes, uploaded_by)
  VALUES (p_property_id, p_channel_id, p_key, p_file_name, p_mime_type, p_size_bytes, p_user_id)
  RETURNING id INTO v_file;

  IF p_channel_id IS NOT NULL THEN
    INSERT INTO public.chat_messages (property_id, channel_id, sender_id, body, file_id)
    VALUES (p_property_id, p_channel_id, p_user_id, v_caption, v_file) RETURNING id INTO v_msg;
    UPDATE public.chat_channels SET last_message_at = now() WHERE id = p_channel_id;
  END IF;
  RETURN jsonb_build_object('file_id', v_file, 'message_id', v_msg);
END $$;

-- The file, if this person may open it.
CREATE OR REPLACE FUNCTION public.staff_file_for_user(p_file_id UUID, p_user_id UUID)
RETURNS TABLE (property_id UUID, r2_key TEXT, file_name TEXT, mime_type TEXT, size_bytes BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT f.property_id, f.r2_key, f.file_name, f.mime_type, f.size_bytes
    FROM public.staff_files f
   WHERE f.id = p_file_id AND f.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM public.property_members m
                  WHERE m.property_id = f.property_id AND m.user_id = p_user_id AND m.is_active)
     AND (f.channel_id IS NULL OR public.vh_chat_access(f.channel_id, p_user_id));
$$;

-- The uploader, or an owner / manager, removes a file. Marks it (and the chat
-- message carrying it) deleted and returns the R2 key and size so the caller
-- can delete the object and give the storage back.
CREATE OR REPLACE FUNCTION public.remove_staff_file(p_file_id UUID, p_user_id UUID)
RETURNS TABLE (r2_key TEXT, size_bytes BIGINT)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_file public.staff_files; v_role TEXT;
BEGIN
  SELECT * INTO v_file FROM public.staff_files WHERE id = p_file_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT m.role INTO v_role FROM public.property_members m
   WHERE m.property_id = v_file.property_id AND m.user_id = p_user_id AND m.is_active;
  IF v_role IS NULL OR (v_file.channel_id IS NOT NULL AND NOT public.vh_chat_access(v_file.channel_id, p_user_id)) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_file.uploaded_by IS DISTINCT FROM p_user_id AND v_role NOT IN ('owner', 'manager') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE public.staff_files SET deleted_at = now(), deleted_by = p_user_id WHERE id = p_file_id;
  UPDATE public.chat_messages SET deleted_at = now(), body = NULL WHERE file_id = p_file_id AND deleted_at IS NULL;
  RETURN QUERY SELECT v_file.r2_key, v_file.size_bytes;
END $$;

-- -----------------------------------------------------------------------------
-- Privileges
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.vh_chat_access(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.vh_chat_default_channels(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_properties_chat_defaults() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_access_chat_channel(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_overview(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.chat_directory(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_my_display_name(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_chat_channel(UUID, TEXT, TEXT[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.open_direct_chat(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.send_chat_message(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_chat_message(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_chat_read(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.add_staff_file(UUID, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_file_for_user(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.remove_staff_file(UUID, UUID) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.can_access_chat_channel(UUID), public.chat_overview(UUID), public.chat_directory(UUID),
  public.set_my_display_name(UUID, TEXT), public.create_chat_channel(UUID, TEXT, TEXT[]),
  public.open_direct_chat(UUID, UUID), public.send_chat_message(UUID, TEXT), public.delete_chat_message(UUID),
  public.mark_chat_read(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.vh_chat_access(UUID, UUID), public.vh_chat_default_channels(UUID),
  public.add_staff_file(UUID, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TEXT),
  public.staff_file_for_user(UUID, UUID), public.remove_staff_file(UUID, UUID) TO service_role;

-- -----------------------------------------------------------------------------
-- Realtime: new messages, channels and shared files appear live (RLS applies).
-- -----------------------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['chat_channels', 'chat_messages', 'staff_files'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;
