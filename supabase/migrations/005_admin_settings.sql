-- =============================================================================
-- 005_admin_settings.sql — Platform admin panel and clinic settings (Sprint 5)
--
--   * platform_admins + is_platform_admin(): the agency (SaaS owner) accounts.
--     Service role only; the app checks it server-side, then writes clinics
--     with the service role. Clinic users still cannot change plan or quotas.
--   * clinics.status: active | suspended. Suspended clinics have their public
--     site and online booking switched off; the staff app keeps working so
--     patient care and RA 10173 exports are never cut off.
--   * get_public_clinic() now also returns status.
--   * plan_max_branches(), update_clinic_site(): owners edit theme_config only,
--     within their package (branches, website doctors).
--   * get_clinic_members(): roster with emails for owners.
--   * A clinic can never lose its last active owner.
--   * clinic-public bucket: 5 MB images, owners write.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Platform admins
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
-- No policies: only the service role reads or writes this table.
REVOKE ALL ON public.platform_admins FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. Clinic status
-- -----------------------------------------------------------------------------
ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
DO $$ BEGIN
  ALTER TABLE public.clinics ADD CONSTRAINT clinics_status_check CHECK (status IN ('active', 'suspended'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DROP FUNCTION IF EXISTS public.get_public_clinic(TEXT, TEXT);
CREATE FUNCTION public.get_public_clinic(p_slug TEXT DEFAULT NULL, p_domain TEXT DEFAULT NULL)
RETURNS TABLE (
  id UUID,
  slug TEXT,
  custom_domain TEXT,
  name TEXT,
  plan_tier TEXT,
  max_doctors INT,
  max_staff INT,
  storage_quota_bytes BIGINT,
  drive_sync_enabled BOOLEAN,
  theme_config JSONB,
  status TEXT
)
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT c.id, c.slug, c.custom_domain, c.name, c.plan_tier, c.max_doctors, c.max_staff,
         c.storage_quota_bytes, c.drive_sync_enabled, c.theme_config, c.status
  FROM public.clinics c
  WHERE (p_slug IS NOT NULL AND c.slug = lower(p_slug))
     OR (p_domain IS NOT NULL AND c.custom_domain = lower(p_domain))
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.get_public_clinic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_clinic(TEXT, TEXT) TO anon, authenticated;

-- Online bookings are refused while a clinic is suspended (walk-ins still work).
CREATE OR REPLACE FUNCTION public.refuse_booking_when_suspended()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.visit_type = 'online_booking'
     AND EXISTS (SELECT 1 FROM public.clinics WHERE id = NEW.clinic_id AND status = 'suspended') THEN
    RAISE EXCEPTION 'clinic_suspended' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_refuse_booking_when_suspended ON public.appointments;
CREATE TRIGGER trg_refuse_booking_when_suspended
  BEFORE INSERT ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.refuse_booking_when_suspended();

-- -----------------------------------------------------------------------------
-- 3. Package branch caps (mirror lib/plans.ts maxBranches)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.plan_max_branches(p_tier TEXT)
RETURNS INT LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE p_tier WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 999 END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Owners edit their website (theme_config only)
-- The app validates and normalises the payload (lib/settings/site.ts); this
-- function re-checks ownership, size and package limits so a direct API call
-- cannot go around them.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_clinic_site(p_clinic_id UUID, p_theme JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER VOLATILE
SET search_path = public
AS $$
DECLARE
  v_clinic public.clinics%ROWTYPE;
  v_branches INT;
  v_doctors INT;
BEGIN
  IF NOT public.is_clinic_owner(p_clinic_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_theme IS NULL OR jsonb_typeof(p_theme) <> 'object' THEN
    RAISE EXCEPTION 'invalid_theme';
  END IF;
  IF octet_length(p_theme::text) > 65536 THEN
    RAISE EXCEPTION 'theme_too_large';
  END IF;

  SELECT * INTO v_clinic FROM public.clinics WHERE id = p_clinic_id FOR UPDATE;

  v_branches := CASE WHEN jsonb_typeof(p_theme->'branches') = 'array' THEN jsonb_array_length(p_theme->'branches') ELSE 0 END;
  v_doctors := CASE WHEN jsonb_typeof(p_theme->'doctors') = 'array' THEN jsonb_array_length(p_theme->'doctors') ELSE 0 END;
  IF v_branches > public.plan_max_branches(v_clinic.plan_tier) THEN
    RAISE EXCEPTION 'branch_limit';
  END IF;
  IF v_doctors > v_clinic.max_doctors THEN
    RAISE EXCEPTION 'doctor_limit';
  END IF;

  UPDATE public.clinics SET theme_config = p_theme WHERE id = p_clinic_id;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, auth.uid(), 'clinic.site_updated', 'clinics', p_clinic_id,
          jsonb_build_object('branches', v_branches, 'doctors', v_doctors));

  RETURN p_theme;
END;
$$;
REVOKE ALL ON FUNCTION public.update_clinic_site(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_clinic_site(UUID, JSONB) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Staff roster with emails (owners only)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_clinic_members(p_clinic_id UUID)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  email TEXT,
  role TEXT,
  is_active BOOLEAN,
  invite_pending BOOLEAN
)
LANGUAGE plpgsql SECURITY DEFINER STABLE
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_clinic_owner(p_clinic_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
    SELECT m.id, m.user_id, u.email::text, m.role, m.is_active, (u.email_confirmed_at IS NULL)
    FROM public.clinic_members m
    JOIN auth.users u ON u.id = m.user_id
    WHERE m.clinic_id = p_clinic_id
    ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'doctor' THEN 1 ELSE 2 END, u.email;
END;
$$;
REVOKE ALL ON FUNCTION public.get_clinic_members(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_clinic_members(UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. Never leave a clinic without an active owner
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_last_owner()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Whole clinic being deleted: nothing to protect.
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.clinics WHERE id = OLD.clinic_id) THEN
    RETURN OLD;
  END IF;
  IF OLD.role = 'owner' AND OLD.is_active
     AND (TG_OP = 'DELETE' OR NEW.role <> 'owner' OR NOT NEW.is_active)
     AND NOT EXISTS (
       SELECT 1 FROM public.clinic_members
       WHERE clinic_id = OLD.clinic_id AND role = 'owner' AND is_active AND id <> OLD.id
     ) THEN
    RAISE EXCEPTION 'last_owner' USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_last_owner ON public.clinic_members;
CREATE TRIGGER trg_protect_last_owner
  BEFORE UPDATE OF role, is_active OR DELETE ON public.clinic_members
  FOR EACH ROW EXECUTE FUNCTION public.protect_last_owner();

-- -----------------------------------------------------------------------------
-- 7. clinic-public bucket: website images, owners write
-- Paths: {clinic_id}/site/{uuid}.{jpg|png|webp}
-- -----------------------------------------------------------------------------
UPDATE storage.buckets
SET file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
WHERE id = 'clinic-public';

DROP POLICY IF EXISTS "Clinic staff manage own public assets" ON storage.objects;
CREATE POLICY "Clinic owners manage own public assets" ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'clinic-public'
    AND public.is_clinic_owner(((storage.foldername(name))[1])::uuid)
  )
  WITH CHECK (
    bucket_id = 'clinic-public'
    AND public.is_clinic_owner(((storage.foldername(name))[1])::uuid)
  );
