-- =============================================================================
-- 021: 14-day free trial (self sign-up at /signup).
--
--   * clinics.status gains 'trial'; clinics.trial_ends_at holds the end.
--     A trial whose end has passed is "ended" by time alone: no cron job has
--     to flip it. clinic_trial_ended() is the one test for it.
--   * Ended trials: the public website and online booking are off (like a
--     suspended clinic), and no new patients, appointments or records can be
--     added. Staff can still sign in, read charts and export patient data
--     (RA 10173), until VELTY converts the clinic to a paid package.
--   * get_public_clinic() also returns trial_ends_at.
--   * sales_leads.source gains 'trial': every sign-up shows in /admin/leads.
--   Sign-up itself runs on the server with the service role (lib/signup).
--   Idempotent: safe to run twice.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Columns
-- -----------------------------------------------------------------------------
ALTER TABLE public.clinics ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ;

ALTER TABLE public.clinics DROP CONSTRAINT IF EXISTS clinics_status_check;
ALTER TABLE public.clinics
  ADD CONSTRAINT clinics_status_check CHECK (status IN ('active', 'suspended', 'trial'));

ALTER TABLE public.clinics DROP CONSTRAINT IF EXISTS clinics_trial_end_check;
ALTER TABLE public.clinics
  ADD CONSTRAINT clinics_trial_end_check CHECK (status <> 'trial' OR trial_ends_at IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_clinics_trial_ends ON public.clinics(trial_ends_at) WHERE status = 'trial';

ALTER TABLE public.sales_leads DROP CONSTRAINT IF EXISTS sales_leads_source_check;
ALTER TABLE public.sales_leads
  ADD CONSTRAINT sales_leads_source_check CHECK (source IN ('website', 'manual', 'trial'));

-- -----------------------------------------------------------------------------
-- 2. Trial state
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.clinic_trial_ended(p_clinic_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinics
    WHERE id = p_clinic_id AND status = 'trial' AND trial_ends_at <= now()
  );
$$;
REVOKE ALL ON FUNCTION public.clinic_trial_ended(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clinic_trial_ended(UUID) TO anon, authenticated, service_role;

-- New patients, appointments (walk-ins too) and records stop when the trial
-- ends. Reads, queue moves on existing visits and exports keep working.
CREATE OR REPLACE FUNCTION public.refuse_insert_when_trial_ended()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.clinic_trial_ended(NEW.clinic_id) THEN
    RAISE EXCEPTION 'trial_ended' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['patients', 'appointments', 'medical_records'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_refuse_insert_when_trial_ended ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_refuse_insert_when_trial_ended BEFORE INSERT ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.refuse_insert_when_trial_ended()', t);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Public clinic lookup: + trial_ends_at
-- -----------------------------------------------------------------------------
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
  status TEXT,
  trial_ends_at TIMESTAMPTZ
)
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = public
AS $$
  SELECT c.id, c.slug, c.custom_domain, c.name, c.plan_tier, c.max_doctors, c.max_staff,
         c.storage_quota_bytes, c.drive_sync_enabled, c.theme_config, c.status, c.trial_ends_at
  FROM public.clinics c
  WHERE (p_slug IS NOT NULL AND c.slug = lower(p_slug))
     OR (p_domain IS NOT NULL AND c.custom_domain = lower(p_domain))
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.get_public_clinic(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_clinic(TEXT, TEXT) TO anon, authenticated;

-- book_public_appointment (002/010/012) checks the clinic itself; the BEFORE
-- INSERT triggers above refuse the row for ended trials whatever the caller.
