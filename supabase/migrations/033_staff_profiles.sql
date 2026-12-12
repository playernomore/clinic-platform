-- =============================================================================
-- 033: Staff profiles (photo, contact details, address, birthday).
--
-- Who sees what (Jefferson, 2026-12-12, per the Data Privacy Act's
-- proportionality rule):
--   * Everyone in the clinic: name, photo and role (clinic_members, as today).
--   * The clinic owner and the person themself: email, mobile, address and
--     birthday (clinic_member_private). Other staff never read these.
--   * Address and birthday are saved only with consent: the staff member ticks
--     it when they fill them in, or the owner confirms the staff member agreed.
--     consent_at / consent_by record it. Removing both clears the consent.
--
--   * clinic_members.photo_path: {clinic_id}/staff/{member_id}-{uuid}.{png|jpg}
--     in the private clinic-branding bucket (015), read by the server only.
--   * save_member_profile(): the one way to write a profile, as the owner or
--     as the staff member. Logs to audit_logs without the values.
--   Idempotent: safe to run twice.
-- =============================================================================

ALTER TABLE public.clinic_members
  ADD COLUMN IF NOT EXISTS photo_path TEXT;
DO $$ BEGIN
  ALTER TABLE public.clinic_members ADD CONSTRAINT clinic_members_photo_path_check CHECK (char_length(photo_path) <= 300);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.clinic_member_private (
  member_id UUID PRIMARY KEY REFERENCES public.clinic_members(id) ON DELETE CASCADE,
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  contact_email TEXT CHECK (char_length(contact_email) <= 254),
  mobile TEXT CHECK (char_length(mobile) <= 30),
  home_address TEXT CHECK (char_length(home_address) <= 300),
  birthday DATE CHECK (birthday IS NULL OR birthday BETWEEN DATE '1900-01-01' AND DATE '2100-01-01'),
  consent_at TIMESTAMPTZ,
  consent_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((home_address IS NULL AND birthday IS NULL) OR consent_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_clinic_member_private_clinic ON public.clinic_member_private(clinic_id);

ALTER TABLE public.clinic_member_private ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owner or self reads private profile" ON public.clinic_member_private;
CREATE POLICY "Owner or self reads private profile" ON public.clinic_member_private
  FOR SELECT TO authenticated
  USING (
    public.is_clinic_owner(clinic_id)
    OR EXISTS (SELECT 1 FROM public.clinic_members m WHERE m.id = member_id AND m.user_id = auth.uid())
  );
-- No write policies: save_member_profile() writes.
REVOKE INSERT, UPDATE, DELETE ON public.clinic_member_private FROM anon, authenticated;

-- -----------------------------------------------------------------------------
-- save_member_profile(): owner, or the staff member for their own profile.
--   p_consent: the person agreed to keeping their address and birthday.
--   Needed when either is filled in and no consent is on file yet.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_member_profile(
  p_member_id UUID,
  p_display_name TEXT,
  p_contact_email TEXT,
  p_mobile TEXT,
  p_home_address TEXT,
  p_birthday DATE,
  p_consent BOOLEAN DEFAULT FALSE
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_member public.clinic_members;
  v_existing public.clinic_member_private;
  v_name TEXT := nullif(btrim(coalesce(p_display_name, '')), '');
  v_email TEXT := nullif(lower(btrim(coalesce(p_contact_email, ''))), '');
  v_mobile TEXT := nullif(btrim(coalesce(p_mobile, '')), '');
  v_address TEXT := nullif(btrim(coalesce(p_home_address, '')), '');
  v_consent_at TIMESTAMPTZ;
  v_consent_by UUID;
BEGIN
  SELECT * INTO v_member FROM public.clinic_members WHERE id = p_member_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF NOT (public.is_clinic_owner(v_member.clinic_id) OR (v_member.user_id = auth.uid() AND v_member.is_active)) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF char_length(v_name) > 120 THEN RAISE EXCEPTION 'invalid_name' USING ERRCODE = '22023'; END IF;
  IF v_email IS NOT NULL AND (char_length(v_email) > 254 OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') THEN
    RAISE EXCEPTION 'invalid_email' USING ERRCODE = '22023';
  END IF;
  IF v_mobile IS NOT NULL AND v_mobile !~ '^\+?[0-9 ()-]{7,20}$' THEN
    RAISE EXCEPTION 'invalid_mobile' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_address) > 300 THEN RAISE EXCEPTION 'invalid_address' USING ERRCODE = '22023'; END IF;
  IF p_birthday IS NOT NULL AND (p_birthday < DATE '1900-01-01' OR p_birthday > (now() AT TIME ZONE 'Asia/Manila')::date) THEN
    RAISE EXCEPTION 'invalid_birthday' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing FROM public.clinic_member_private WHERE member_id = p_member_id FOR UPDATE;
  IF v_address IS NULL AND p_birthday IS NULL THEN
    v_consent_at := NULL; -- nothing sensitive kept: the consent goes too
    v_consent_by := NULL;
  ELSIF coalesce(p_consent, FALSE) THEN
    v_consent_at := coalesce(v_existing.consent_at, now());
    v_consent_by := CASE WHEN v_existing.consent_at IS NOT NULL THEN v_existing.consent_by ELSE auth.uid() END;
  ELSIF v_existing.consent_at IS NOT NULL THEN
    v_consent_at := v_existing.consent_at;
    v_consent_by := v_existing.consent_by;
  ELSE
    RAISE EXCEPTION 'consent_required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.clinic_members SET display_name = v_name WHERE id = p_member_id;

  INSERT INTO public.clinic_member_private AS p
    (member_id, clinic_id, contact_email, mobile, home_address, birthday, consent_at, consent_by, updated_at)
  VALUES (p_member_id, v_member.clinic_id, v_email, v_mobile, v_address, p_birthday, v_consent_at, v_consent_by, now())
  ON CONFLICT (member_id) DO UPDATE SET
    contact_email = EXCLUDED.contact_email, mobile = EXCLUDED.mobile, home_address = EXCLUDED.home_address,
    birthday = EXCLUDED.birthday, consent_at = EXCLUDED.consent_at, consent_by = EXCLUDED.consent_by, updated_at = now();

  -- Which fields are filled, never their values.
  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (v_member.clinic_id, auth.uid(), 'member.profile_updated', 'clinic_members', p_member_id,
          jsonb_build_object('self', v_member.user_id = auth.uid(), 'email', v_email IS NOT NULL, 'mobile', v_mobile IS NOT NULL,
                             'address', v_address IS NOT NULL, 'birthday', p_birthday IS NOT NULL));
END;
$$;
REVOKE ALL ON FUNCTION public.save_member_profile(UUID, TEXT, TEXT, TEXT, TEXT, DATE, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_member_profile(UUID, TEXT, TEXT, TEXT, TEXT, DATE, BOOLEAN) TO authenticated;
