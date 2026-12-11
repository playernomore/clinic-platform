-- =============================================================================
-- 027_staff_chat.sql — Staff chat & file sharing inside one clinic.
--
--   * clinics.has_staff_chat: the add-on for Package A. Package B and C have
--     chat included (clinic_has_chat()).
--   * chat_rooms: one "General" room per clinic (every active staff member)
--     and 1-to-1 direct rooms (only the two people in them; the owner cannot
--     read other people's direct messages).
--   * chat_messages: text, an optional patient tag, an optional file in the
--     private staff-files bucket at {clinic_id}/chat/{uuid}.{ext} (ids only,
--     the original file name lives in this table, never in the path).
--   * chat_reads: per person "read up to" marker for unread counts.
--   * Writes only through the RPCs below (SECURITY DEFINER); reads through
--     RLS, which Supabase Realtime also applies.
--   * Files count toward storage_used_bytes (track_record_storage()).
--   * log_audit_event() accepts chat_messages (and the other targets the app
--     already sends: clinic_members, dispensary_sales).
--   * apply_clinic_upgrade() / remove_clinic_addon(): addon_staff_chat.
--
-- Every statement is safe to run twice.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Add-on flag and catalog entry
-- -----------------------------------------------------------------------------
ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS has_staff_chat BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO public.upgrade_catalog (code, name, billing_type, price_php, sort_order) VALUES
  ('addon_staff_chat', 'Staff Chat & File Sharing', 'recurring', 190, 35)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name, billing_type = EXCLUDED.billing_type,
  price_php = EXCLUDED.price_php, sort_order = EXCLUDED.sort_order;

-- Staff chat: the add-on, or Package B/C. Mirrors lib/plans.ts hasStaffChat().
CREATE OR REPLACE FUNCTION public.clinic_has_chat(target_clinic_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinics
    WHERE id = target_clinic_id AND (has_staff_chat OR plan_tier IN ('B', 'C'))
  );
$$;
REVOKE ALL ON FUNCTION public.clinic_has_chat(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clinic_has_chat(UUID) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Tables
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chat_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('general', 'direct')),
  -- Direct rooms: the two people, smaller id first.
  user_a UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  user_b UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  last_message_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_rooms_shape CHECK (
    (kind = 'general' AND user_a IS NULL AND user_b IS NULL)
    OR (kind = 'direct' AND user_a IS NOT NULL AND user_b IS NOT NULL AND user_a < user_b)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_rooms_general ON public.chat_rooms(clinic_id) WHERE kind = 'general';
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_rooms_direct ON public.chat_rooms(clinic_id, user_a, user_b) WHERE kind = 'direct';

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  room_id UUID NOT NULL REFERENCES public.chat_rooms(id) ON DELETE CASCADE,
  sender_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  body TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 4000),
  patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
  file_path TEXT UNIQUE,
  file_name TEXT CHECK (char_length(file_name) <= 200),
  file_size_bytes BIGINT CHECK (file_size_bytes >= 0),
  file_mime TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  edited_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_room ON public.chat_messages(room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_files
  ON public.chat_messages(clinic_id, created_at DESC) WHERE file_path IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.chat_reads (
  room_id UUID NOT NULL REFERENCES public.chat_rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, user_id)
);

-- -----------------------------------------------------------------------------
-- 3. Access helpers and RLS (read-only for clients; writes go through RPCs)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_access_chat_room(p_room_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.chat_rooms r
    WHERE r.id = p_room_id
      AND public.is_clinic_member(r.clinic_id)
      AND public.clinic_has_chat(r.clinic_id)
      AND (r.kind = 'general' OR auth.uid() IN (r.user_a, r.user_b))
  );
$$;
REVOKE ALL ON FUNCTION public.can_access_chat_room(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_chat_room(UUID) TO authenticated;

ALTER TABLE public.chat_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members read their chat rooms" ON public.chat_rooms;
CREATE POLICY "Members read their chat rooms" ON public.chat_rooms
  FOR SELECT TO authenticated USING (public.can_access_chat_room(id));

DROP POLICY IF EXISTS "Members read messages in their rooms" ON public.chat_messages;
CREATE POLICY "Members read messages in their rooms" ON public.chat_messages
  FOR SELECT TO authenticated USING (public.can_access_chat_room(room_id));

DROP POLICY IF EXISTS "People read their own read markers" ON public.chat_reads;
CREATE POLICY "People read their own read markers" ON public.chat_reads
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Realtime: the chat page listens to new and changed messages (RLS applies).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'chat_messages'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. staff-files bucket: private, 25 MB, documents and images
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('staff-files', 'staff-files', FALSE, 26214400, ARRAY[
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
])
ON CONFLICT (id) DO UPDATE SET
  public = FALSE, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- A file may be read by whoever can read the (not deleted) message it is in.
CREATE OR REPLACE FUNCTION public.can_read_chat_file(p_name TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.chat_messages m
    WHERE m.file_path = p_name AND m.deleted_at IS NULL AND public.can_access_chat_room(m.room_id)
  );
$$;
-- A file may be removed once no live message uses it (a deleted message, or
-- an upload that was never sent).
CREATE OR REPLACE FUNCTION public.chat_file_in_use(p_name TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.file_path = p_name AND m.deleted_at IS NULL);
$$;
REVOKE ALL ON FUNCTION public.can_read_chat_file(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat_file_in_use(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_read_chat_file(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_file_in_use(TEXT) TO authenticated;

DROP POLICY IF EXISTS "Staff upload chat files" ON storage.objects;
CREATE POLICY "Staff upload chat files" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'staff-files'
    AND (storage.foldername(name))[2] = 'chat'
    AND public.is_clinic_member(public.object_clinic_id(name))
    AND public.clinic_has_chat(public.object_clinic_id(name))
  );

DROP POLICY IF EXISTS "Staff read chat files in their rooms" ON storage.objects;
CREATE POLICY "Staff read chat files in their rooms" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'staff-files'
    AND (
      public.can_read_chat_file(name)
      -- Unsent uploads and files of deleted messages, so they can be removed
      -- (storage deletes need the row to be visible). Random ids, no content.
      OR (public.is_clinic_member(public.object_clinic_id(name)) AND NOT public.chat_file_in_use(name))
    )
  );

DROP POLICY IF EXISTS "Staff remove unused chat files" ON storage.objects;
CREATE POLICY "Staff remove unused chat files" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'staff-files'
    AND public.is_clinic_member(public.object_clinic_id(name))
    AND NOT public.chat_file_in_use(name)
  );

-- Storage usage now also counts staff-files (same body as 013 otherwise).
CREATE OR REPLACE FUNCTION public.track_record_storage()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_size BIGINT := 0;
  v_new_size BIGINT := 0;
  v_old_clinic UUID;
  v_new_clinic UUID;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.bucket_id IN ('patient-records', 'clinic-public', 'staff-files') THEN
    v_old_clinic := public.object_clinic_id(OLD.name);
    v_old_size := coalesce((OLD.metadata->>'size')::BIGINT, 0);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.bucket_id IN ('patient-records', 'clinic-public', 'staff-files') THEN
    v_new_clinic := public.object_clinic_id(NEW.name);
    v_new_size := coalesce((NEW.metadata->>'size')::BIGINT, 0);
  END IF;

  IF v_old_clinic IS NOT NULL AND v_old_clinic IS NOT DISTINCT FROM v_new_clinic THEN
    IF v_new_size <> v_old_size THEN
      UPDATE public.clinics
      SET storage_used_bytes = greatest(storage_used_bytes + v_new_size - v_old_size, 0)
      WHERE id = v_new_clinic;
    END IF;
  ELSE
    IF v_old_clinic IS NOT NULL AND v_old_size <> 0 THEN
      UPDATE public.clinics SET storage_used_bytes = greatest(storage_used_bytes - v_old_size, 0)
      WHERE id = v_old_clinic;
    END IF;
    IF v_new_clinic IS NOT NULL AND v_new_size <> 0 THEN
      UPDATE public.clinics SET storage_used_bytes = storage_used_bytes + v_new_size
      WHERE id = v_new_clinic;
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. RPCs
-- -----------------------------------------------------------------------------

-- Common check: signed-in active member of a clinic that has chat.
CREATE OR REPLACE FUNCTION public.chat_require_clinic(p_clinic_id UUID)
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_clinic_member(p_clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF NOT public.clinic_has_chat(p_clinic_id) THEN
    RAISE EXCEPTION 'addon_required' USING ERRCODE = '22023';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.chat_require_clinic(UUID) FROM PUBLIC;

-- Rooms I can open (General is created on first use), newest activity first.
CREATE OR REPLACE FUNCTION public.chat_room_list(p_clinic_id UUID)
RETURNS TABLE (room_id UUID, kind TEXT, other_user_id UUID, last_message_at TIMESTAMPTZ, unread_count INT)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_me UUID := auth.uid();
BEGIN
  PERFORM public.chat_require_clinic(p_clinic_id);
  INSERT INTO public.chat_rooms (clinic_id, kind) VALUES (p_clinic_id, 'general')
  ON CONFLICT (clinic_id) WHERE kind = 'general' DO NOTHING;

  RETURN QUERY
  SELECT r.id, r.kind,
         CASE WHEN r.kind = 'direct' THEN CASE WHEN r.user_a = v_me THEN r.user_b ELSE r.user_a END END,
         r.last_message_at,
         (SELECT count(*)::INT FROM public.chat_messages m
           WHERE m.room_id = r.id AND m.deleted_at IS NULL
             AND m.sender_id IS DISTINCT FROM v_me
             AND m.created_at > coalesce(cr.last_read_at, '-infinity'::timestamptz))
  FROM public.chat_rooms r
  LEFT JOIN public.chat_reads cr ON cr.room_id = r.id AND cr.user_id = v_me
  WHERE r.clinic_id = p_clinic_id AND (r.kind = 'general' OR v_me IN (r.user_a, r.user_b))
  ORDER BY (r.kind = 'general') DESC, r.last_message_at DESC NULLS LAST;
END;
$$;
REVOKE ALL ON FUNCTION public.chat_room_list(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_room_list(UUID) TO authenticated;

-- Unread messages across my rooms, for the nav badge. 0 when chat is off.
CREATE OR REPLACE FUNCTION public.chat_unread_total(p_clinic_id UUID)
RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN auth.uid() IS NULL OR NOT public.is_clinic_member(p_clinic_id) OR NOT public.clinic_has_chat(p_clinic_id) THEN 0
  ELSE (
    SELECT count(*)::INT
    FROM public.chat_rooms r
    JOIN public.chat_messages m ON m.room_id = r.id
    LEFT JOIN public.chat_reads cr ON cr.room_id = r.id AND cr.user_id = auth.uid()
    WHERE r.clinic_id = p_clinic_id
      AND (r.kind = 'general' OR auth.uid() IN (r.user_a, r.user_b))
      AND m.deleted_at IS NULL
      AND m.sender_id IS DISTINCT FROM auth.uid()
      AND m.created_at > coalesce(cr.last_read_at, '-infinity'::timestamptz)
  ) END;
$$;
REVOKE ALL ON FUNCTION public.chat_unread_total(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_unread_total(UUID) TO authenticated;

-- Everyone on staff (active), with a name to show: the doctor's printed name,
-- else their email. Colleagues only; any member may read it.
CREATE OR REPLACE FUNCTION public.chat_roster(p_clinic_id UUID)
RETURNS TABLE (user_id UUID, role TEXT, name TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.chat_require_clinic(p_clinic_id);
  RETURN QUERY
  SELECT m.user_id, m.role, coalesce(nullif(btrim(m.display_name), ''), u.email::text, 'Staff')
  FROM public.clinic_members m
  LEFT JOIN auth.users u ON u.id = m.user_id
  WHERE m.clinic_id = p_clinic_id AND m.is_active
  ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'doctor' THEN 1 ELSE 2 END, 3;
END;
$$;
REVOKE ALL ON FUNCTION public.chat_roster(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_roster(UUID) TO authenticated;

-- The direct room between me and another active staff member (created once).
CREATE OR REPLACE FUNCTION public.open_direct_room(p_clinic_id UUID, p_other_user_id UUID)
RETURNS UUID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me UUID := auth.uid();
  v_a UUID;
  v_b UUID;
  v_id UUID;
BEGIN
  PERFORM public.chat_require_clinic(p_clinic_id);
  IF p_other_user_id IS NULL OR p_other_user_id = v_me OR NOT EXISTS (
    SELECT 1 FROM public.clinic_members
    WHERE clinic_id = p_clinic_id AND user_id = p_other_user_id AND is_active
  ) THEN
    RAISE EXCEPTION 'invalid_person' USING ERRCODE = '22023';
  END IF;
  v_a := least(v_me, p_other_user_id);
  v_b := greatest(v_me, p_other_user_id);
  INSERT INTO public.chat_rooms (clinic_id, kind, user_a, user_b) VALUES (p_clinic_id, 'direct', v_a, v_b)
  ON CONFLICT (clinic_id, user_a, user_b) WHERE kind = 'direct' DO NOTHING;
  SELECT id INTO v_id FROM public.chat_rooms
  WHERE clinic_id = p_clinic_id AND kind = 'direct' AND user_a = v_a AND user_b = v_b;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.open_direct_room(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_direct_room(UUID, UUID) TO authenticated;

-- Send a message: text, an optional patient tag, an optional uploaded file.
-- The file must already be in staff-files under this clinic; size and type
-- come from storage, not the browser. 'over_quota' lets the app remove it.
CREATE OR REPLACE FUNCTION public.send_chat_message(
  p_room_id UUID,
  p_body TEXT,
  p_patient_id UUID DEFAULT NULL,
  p_file_path TEXT DEFAULT NULL,
  p_file_name TEXT DEFAULT NULL
) RETURNS public.chat_messages
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, storage AS $$
DECLARE
  v_room public.chat_rooms;
  v_body TEXT := btrim(coalesce(p_body, ''));
  v_name TEXT;
  v_size BIGINT;
  v_mime TEXT;
  v_used BIGINT;
  v_quota BIGINT;
  v_msg public.chat_messages;
BEGIN
  SELECT * INTO v_room FROM public.chat_rooms WHERE id = p_room_id;
  IF NOT FOUND OR NOT public.can_access_chat_room(p_room_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_body) > 4000 THEN RAISE EXCEPTION 'invalid_body' USING ERRCODE = '22023'; END IF;
  IF v_body = '' AND p_file_path IS NULL THEN RAISE EXCEPTION 'invalid_body' USING ERRCODE = '22023'; END IF;
  IF p_patient_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.patients WHERE id = p_patient_id AND clinic_id = v_room.clinic_id
  ) THEN
    RAISE EXCEPTION 'invalid_patient' USING ERRCODE = '22023';
  END IF;

  IF p_file_path IS NOT NULL THEN
    IF p_file_path !~ ('^' || v_room.clinic_id::text
                       || '/chat/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp|doc|docx|xls|xlsx)$') THEN
      RAISE EXCEPTION 'invalid_path' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.chat_messages WHERE file_path = p_file_path) THEN
      RAISE EXCEPTION 'already_saved' USING ERRCODE = '22023';
    END IF;
    SELECT (o.metadata->>'size')::BIGINT, o.metadata->>'mimetype' INTO v_size, v_mime
    FROM storage.objects o WHERE o.bucket_id = 'staff-files' AND o.name = p_file_path;
    IF v_size IS NULL THEN RAISE EXCEPTION 'upload_missing' USING ERRCODE = '22023'; END IF;
    -- The storage trigger already counted this file.
    SELECT storage_used_bytes, storage_quota_bytes INTO v_used, v_quota
    FROM public.clinics WHERE id = v_room.clinic_id FOR UPDATE;
    IF v_used > v_quota THEN RAISE EXCEPTION 'over_quota' USING ERRCODE = '22023'; END IF;
    v_name := left(btrim(regexp_replace(coalesce(p_file_name, ''), '[\/\\[:cntrl:]]+', ' ', 'g')), 200);
    IF v_name = '' THEN v_name := 'file'; END IF;
  END IF;

  INSERT INTO public.chat_messages (clinic_id, room_id, sender_id, body, patient_id, file_path, file_name, file_size_bytes, file_mime)
  VALUES (v_room.clinic_id, p_room_id, auth.uid(), v_body, p_patient_id, p_file_path, v_name, v_size, v_mime)
  RETURNING * INTO v_msg;

  UPDATE public.chat_rooms SET last_message_at = v_msg.created_at WHERE id = p_room_id;
  INSERT INTO public.chat_reads (room_id, user_id, last_read_at) VALUES (p_room_id, auth.uid(), v_msg.created_at)
  ON CONFLICT (room_id, user_id) DO UPDATE SET last_read_at = greatest(public.chat_reads.last_read_at, EXCLUDED.last_read_at);

  IF p_file_path IS NOT NULL THEN
    -- RA 10173 trail: who shared a file and where. Never the file name or text.
    INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
    VALUES (v_room.clinic_id, auth.uid(), 'chat.file_shared', 'chat_messages', v_msg.id,
            jsonb_build_object('room', v_room.kind, 'mime', v_mime, 'size', v_size)
            || CASE WHEN p_patient_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('patient_id', p_patient_id) END);
  END IF;
  RETURN v_msg;
END;
$$;
REVOKE ALL ON FUNCTION public.send_chat_message(UUID, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_chat_message(UUID, TEXT, UUID, TEXT, TEXT) TO authenticated;

-- The sender edits their own message text.
CREATE OR REPLACE FUNCTION public.edit_chat_message(p_message_id UUID, p_body TEXT)
RETURNS public.chat_messages
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_msg public.chat_messages;
  v_body TEXT := btrim(coalesce(p_body, ''));
BEGIN
  SELECT * INTO v_msg FROM public.chat_messages WHERE id = p_message_id FOR UPDATE;
  IF NOT FOUND OR v_msg.deleted_at IS NOT NULL OR NOT public.can_access_chat_room(v_msg.room_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF v_msg.sender_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '22023'; END IF;
  IF char_length(v_body) > 4000 OR (v_body = '' AND v_msg.file_path IS NULL) THEN
    RAISE EXCEPTION 'invalid_body' USING ERRCODE = '22023';
  END IF;
  UPDATE public.chat_messages SET body = v_body, edited_at = NOW() WHERE id = p_message_id RETURNING * INTO v_msg;
  RETURN v_msg;
END;
$$;
REVOKE ALL ON FUNCTION public.edit_chat_message(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_chat_message(UUID, TEXT) TO authenticated;

-- The sender (or the owner, in General) deletes a message. Returns the file
-- path, if any, so the app can remove the file from storage (and the quota).
CREATE OR REPLACE FUNCTION public.delete_chat_message(p_message_id UUID)
RETURNS TEXT
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_msg public.chat_messages;
  v_room public.chat_rooms;
BEGIN
  SELECT * INTO v_msg FROM public.chat_messages WHERE id = p_message_id FOR UPDATE;
  IF NOT FOUND OR v_msg.deleted_at IS NOT NULL OR NOT public.can_access_chat_room(v_msg.room_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_room FROM public.chat_rooms WHERE id = v_msg.room_id;
  IF v_msg.sender_id IS DISTINCT FROM auth.uid() AND NOT (
    v_room.kind = 'general' AND EXISTS (
      SELECT 1 FROM public.clinic_members
      WHERE clinic_id = v_msg.clinic_id AND user_id = auth.uid() AND role = 'owner' AND is_active
    )
  ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '22023';
  END IF;

  UPDATE public.chat_messages
  SET body = '', patient_id = NULL, file_name = NULL, file_mime = NULL, deleted_at = NOW()
  WHERE id = p_message_id;

  IF v_msg.file_path IS NOT NULL THEN
    INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
    VALUES (v_msg.clinic_id, auth.uid(), 'chat.file_deleted', 'chat_messages', v_msg.id,
            jsonb_build_object('room', v_room.kind, 'size', v_msg.file_size_bytes));
  END IF;
  RETURN v_msg.file_path;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_chat_message(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_chat_message(UUID) TO authenticated;

-- I have read this room up to now.
CREATE OR REPLACE FUNCTION public.mark_chat_room_read(p_room_id UUID)
RETURNS VOID
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_access_chat_room(p_room_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.chat_reads (room_id, user_id, last_read_at) VALUES (p_room_id, auth.uid(), NOW())
  ON CONFLICT (room_id, user_id) DO UPDATE SET last_read_at = NOW();
END;
$$;
REVOKE ALL ON FUNCTION public.mark_chat_room_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_chat_room_read(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. log_audit_event(): also chat_messages, clinic_members, dispensary_sales
-- (same body as 004 otherwise).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_audit_event(
  p_clinic_id UUID,
  p_action TEXT,
  p_target_table TEXT,
  p_target_id UUID DEFAULT NULL,
  p_details JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER VOLATILE
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_clinic_member(p_clinic_id) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF p_action !~ '^[a-z_]+(\.[a-z_]+){1,3}$' OR char_length(p_action) > 64 THEN
    RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023';
  END IF;
  IF p_target_table NOT IN ('patients', 'appointments', 'medical_records', 'clinics', 'audit_logs',
                            'clinic_members', 'dispensary_sales', 'chat_messages') THEN
    RAISE EXCEPTION 'invalid_target' USING ERRCODE = '22023';
  END IF;
  IF p_details IS NULL OR jsonb_typeof(p_details) <> 'object' OR pg_column_size(p_details) > 2048 THEN
    RAISE EXCEPTION 'invalid_details' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, auth.uid(), p_action, p_target_table, p_target_id, p_details)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.log_audit_event(UUID, TEXT, TEXT, UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_audit_event(UUID, TEXT, TEXT, UUID, JSONB) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. Add-on switches: 014's functions plus addon_staff_chat.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_clinic_upgrade(
  p_clinic_id UUID,
  p_code TEXT,
  p_quantity INT DEFAULT 1,
  p_invoice_item_id UUID DEFAULT NULL,
  p_actor UUID DEFAULT NULL
) RETURNS public.clinic_upgrades
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_item public.upgrade_catalog;
  v_clinic public.clinics;
  v_existing public.clinic_upgrades;
  v_qty INT := coalesce(p_quantity, 1);
  v_details JSONB := '{}'::jsonb;
  v_upgrade public.clinic_upgrades;
  v_is_flag BOOLEAN;
BEGIN
  IF p_invoice_item_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.clinic_upgrades WHERE invoice_item_id = p_invoice_item_id;
    IF FOUND THEN RETURN v_existing; END IF;
  END IF;

  SELECT * INTO v_item FROM public.upgrade_catalog WHERE code = p_code AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown_code' USING ERRCODE = '22023'; END IF;
  IF v_qty < 1 OR v_qty > 1000 THEN RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = '22023'; END IF;

  SELECT * INTO v_clinic FROM public.clinics WHERE id = p_clinic_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;

  v_is_flag := p_code IN ('addon_dispensary', 'addon_custom_templates', 'addon_audit_logs', 'addon_staff_chat');
  IF v_is_flag THEN v_qty := 1; END IF;

  CASE p_code
    WHEN 'addon_dispensary' THEN
      v_details := jsonb_build_object('already_active', v_clinic.has_dispensary);
      UPDATE public.clinics SET has_dispensary = TRUE WHERE id = p_clinic_id;
    WHEN 'addon_custom_templates' THEN
      v_details := jsonb_build_object('already_active', v_clinic.has_custom_templates);
      UPDATE public.clinics SET has_custom_templates = TRUE WHERE id = p_clinic_id;
    WHEN 'addon_audit_logs' THEN
      v_details := jsonb_build_object('already_active', v_clinic.has_audit_logs);
      UPDATE public.clinics SET has_audit_logs = TRUE WHERE id = p_clinic_id;
    WHEN 'addon_staff_chat' THEN
      v_details := jsonb_build_object('already_active', v_clinic.has_staff_chat);
      UPDATE public.clinics SET has_staff_chat = TRUE WHERE id = p_clinic_id;
    WHEN 'addon_sms_500' THEN
      UPDATE public.clinics SET sms_credits_balance = sms_credits_balance + 500 * v_qty WHERE id = p_clinic_id;
      v_details := jsonb_build_object('credits', 500 * v_qty, 'balance_after', v_clinic.sms_credits_balance + 500 * v_qty);
    WHEN 'addon_extra_doctor' THEN
      UPDATE public.clinics SET max_doctors = least(max_doctors + v_qty, 999) WHERE id = p_clinic_id;
      v_details := jsonb_build_object('max_doctors', least(v_clinic.max_doctors + v_qty, 999));
    WHEN 'addon_extra_branch' THEN
      UPDATE public.clinics SET max_branches = least(max_branches + v_qty, 999) WHERE id = p_clinic_id;
      v_details := jsonb_build_object('max_branches', least(v_clinic.max_branches + v_qty, 999));
    WHEN 'addon_storage_25gb' THEN
      UPDATE public.clinics SET storage_quota_bytes = storage_quota_bytes + 26843545600::bigint * v_qty WHERE id = p_clinic_id;
      v_details := jsonb_build_object('storage_quota_bytes', v_clinic.storage_quota_bytes + 26843545600::bigint * v_qty);
    ELSE
      -- service_*: one-time Done-For-You work, nothing to switch on.
      IF v_item.billing_type <> 'one_time' THEN
        RAISE EXCEPTION 'unknown_code' USING ERRCODE = '22023';
      END IF;
  END CASE;

  IF v_item.billing_type = 'recurring' THEN
    INSERT INTO public.clinic_addons AS a (clinic_id, code, quantity, monthly_price_php)
    VALUES (p_clinic_id, p_code, v_qty, v_item.price_php)
    ON CONFLICT (clinic_id, code) DO UPDATE SET
      quantity = CASE WHEN v_is_flag THEN 1 ELSE a.quantity + v_qty END,
      monthly_price_php = EXCLUDED.monthly_price_php,
      updated_at = NOW();
  END IF;

  INSERT INTO public.clinic_upgrades (clinic_id, code, action, quantity, billing_type, amount_php, invoice_item_id, details, applied_by)
  VALUES (p_clinic_id, p_code, 'applied', v_qty, v_item.billing_type, v_item.price_php * v_qty, p_invoice_item_id, v_details, p_actor)
  RETURNING * INTO v_upgrade;

  IF p_code = 'addon_sms_500' THEN
    INSERT INTO public.sms_credit_ledger (clinic_id, delta, balance_after, reason, upgrade_id)
    VALUES (p_clinic_id, 500 * v_qty, v_clinic.sms_credits_balance + 500 * v_qty, 'top_up', v_upgrade.id);
  END IF;

  UPDATE public.clinic_upgrade_requests SET status = 'applied', resolved_at = NOW()
  WHERE clinic_id = p_clinic_id AND code = p_code AND status = 'open';

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, p_actor, 'admin.upgrade_applied', 'clinic_upgrades', v_upgrade.id,
          jsonb_build_object('code', p_code, 'quantity', v_qty) || v_details);

  RETURN v_upgrade;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_clinic_upgrade(UUID, TEXT, INT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_clinic_upgrade(UUID, TEXT, INT, UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.remove_clinic_addon(
  p_clinic_id UUID,
  p_code TEXT,
  p_quantity INT DEFAULT 1,
  p_actor UUID DEFAULT NULL
) RETURNS public.clinic_upgrades
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_addon public.clinic_addons;
  v_clinic public.clinics;
  v_qty INT := coalesce(p_quantity, 1);
  v_doctors INT;
  v_upgrade public.clinic_upgrades;
BEGIN
  SELECT * INTO v_clinic FROM public.clinics WHERE id = p_clinic_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_addon FROM public.clinic_addons WHERE clinic_id = p_clinic_id AND code = p_code FOR UPDATE;
  IF NOT FOUND OR v_addon.quantity < 1 THEN RAISE EXCEPTION 'not_active' USING ERRCODE = '22023'; END IF;
  IF p_code IN ('addon_dispensary', 'addon_custom_templates', 'addon_audit_logs', 'addon_staff_chat') THEN v_qty := 1; END IF;
  IF v_qty < 1 OR v_qty > v_addon.quantity THEN RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = '22023'; END IF;

  CASE p_code
    WHEN 'addon_dispensary' THEN UPDATE public.clinics SET has_dispensary = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_custom_templates' THEN UPDATE public.clinics SET has_custom_templates = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_audit_logs' THEN UPDATE public.clinics SET has_audit_logs = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_staff_chat' THEN UPDATE public.clinics SET has_staff_chat = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_extra_doctor' THEN
      SELECT count(*) INTO v_doctors FROM public.clinic_members
      WHERE clinic_id = p_clinic_id AND role = 'doctor' AND is_active;
      IF v_doctors > v_clinic.max_doctors - v_qty THEN RAISE EXCEPTION 'seats_in_use' USING ERRCODE = '22023'; END IF;
      UPDATE public.clinics SET max_doctors = greatest(max_doctors - v_qty, 1) WHERE id = p_clinic_id;
    WHEN 'addon_extra_branch' THEN
      UPDATE public.clinics SET max_branches = greatest(max_branches - v_qty, 1) WHERE id = p_clinic_id;
    WHEN 'addon_storage_25gb' THEN
      IF v_clinic.storage_used_bytes > v_clinic.storage_quota_bytes - 26843545600::bigint * v_qty THEN
        RAISE EXCEPTION 'storage_in_use' USING ERRCODE = '22023';
      END IF;
      UPDATE public.clinics SET storage_quota_bytes = storage_quota_bytes - 26843545600::bigint * v_qty WHERE id = p_clinic_id;
    ELSE RAISE EXCEPTION 'not_active' USING ERRCODE = '22023';
  END CASE;

  IF v_addon.quantity - v_qty = 0 THEN
    DELETE FROM public.clinic_addons WHERE clinic_id = p_clinic_id AND code = p_code;
  ELSE
    UPDATE public.clinic_addons SET quantity = quantity - v_qty, updated_at = NOW()
    WHERE clinic_id = p_clinic_id AND code = p_code;
  END IF;

  INSERT INTO public.clinic_upgrades (clinic_id, code, action, quantity, billing_type, amount_php, applied_by)
  VALUES (p_clinic_id, p_code, 'removed', v_qty, 'recurring', 0, p_actor)
  RETURNING * INTO v_upgrade;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, p_actor, 'admin.addon_removed', 'clinic_upgrades', v_upgrade.id,
          jsonb_build_object('code', p_code, 'quantity', v_qty));
  RETURN v_upgrade;
END;
$$;
REVOKE ALL ON FUNCTION public.remove_clinic_addon(UUID, TEXT, INT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_clinic_addon(UUID, TEXT, INT, UUID) TO service_role;
