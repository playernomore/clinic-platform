-- 013: Website gallery photos (clinic owners upload from Website settings).
--
--   * Website images in the clinic-public bucket ({clinic_id}/site/{uuid}.ext)
--     now count toward clinics.storage_used_bytes, like patient files. The
--     Sprint 3 trigger is widened to both buckets; existing clinic-public
--     objects are added once below. The app checks
--     storage_used_bytes + file size <= storage_quota_bytes before it hands
--     out a signed upload URL.
--   * Gallery size per package: plan_max_gallery() A 0 / B 24 / C 60
--     (= lib/plans.ts maxGalleryPhotos). update_clinic_site() refuses more
--     with 'gallery_limit'.
--   * Removed photos are deleted by the app after a save (owners may delete
--     under their clinic folder: 005 policy); the trigger frees the quota.

CREATE OR REPLACE FUNCTION public.plan_max_gallery(p_tier TEXT)
RETURNS INT
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE p_tier WHEN 'A' THEN 0 WHEN 'B' THEN 24 ELSE 60 END;
$$;

-- -----------------------------------------------------------------------------
-- 1. Storage use: patient-records AND clinic-public
-- -----------------------------------------------------------------------------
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
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.bucket_id IN ('patient-records', 'clinic-public') THEN
    v_old_clinic := public.object_clinic_id(OLD.name);
    v_old_size := coalesce((OLD.metadata->>'size')::BIGINT, 0);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.bucket_id IN ('patient-records', 'clinic-public') THEN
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

-- One-time: add website images uploaded before this migration. Guarded so a
-- re-run does not count them twice.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'gallery_storage_backfilled_013') THEN
    UPDATE public.clinics c
    SET storage_used_bytes = c.storage_used_bytes + s.bytes
    FROM (
      SELECT public.object_clinic_id(o.name) AS clinic_id,
             sum(coalesce((o.metadata->>'size')::BIGINT, 0)) AS bytes
      FROM storage.objects o
      WHERE o.bucket_id = 'clinic-public'
      GROUP BY 1
    ) s
    WHERE s.clinic_id = c.id;
    CREATE FUNCTION public.gallery_storage_backfilled_013() RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS 'SELECT TRUE';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. update_clinic_site: + gallery limit per package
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
  v_photos INT;
  v_saved_photos INT;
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
  v_photos := CASE WHEN jsonb_typeof(p_theme->'gallery') = 'array' THEN jsonb_array_length(p_theme->'gallery') ELSE 0 END;
  IF v_branches > public.plan_max_branches(v_clinic.plan_tier) THEN
    RAISE EXCEPTION 'branch_limit';
  END IF;
  IF v_doctors > v_clinic.max_doctors THEN
    RAISE EXCEPTION 'doctor_limit';
  END IF;
  -- Only a gallery that grows is refused, so a clinic moved to a smaller
  -- package can still save other changes until it trims its photos.
  v_saved_photos := CASE WHEN jsonb_typeof(v_clinic.theme_config->'gallery') = 'array'
                         THEN jsonb_array_length(v_clinic.theme_config->'gallery') ELSE 0 END;
  IF v_photos > public.plan_max_gallery(v_clinic.plan_tier) AND v_photos > v_saved_photos THEN
    RAISE EXCEPTION 'gallery_limit';
  END IF;

  UPDATE public.clinics SET theme_config = p_theme WHERE id = p_clinic_id;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, auth.uid(), 'clinic.site_updated', 'clinics', p_clinic_id,
          jsonb_build_object('branches', v_branches, 'doctors', v_doctors, 'gallery', v_photos));

  RETURN p_theme;
END;
$$;
REVOKE ALL ON FUNCTION public.update_clinic_site(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_clinic_site(UUID, JSONB) TO authenticated;
