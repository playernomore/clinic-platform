-- =============================================================================
-- 022: 7-day grace after the free trial (same rule in every VELTY app,
-- Jefferson 2026-12-10).
--
--   * Day 1-14: the trial. Day 15-21: grace, everything still works and the
--     app shows a "subscribe now" banner. From day 22 the clinic is locked
--     like 021's ended trial: website and online booking off, no new
--     patients, appointments or records; staff can still sign in, read and
--     export (RA 10173).
--   * trial_ends_at keeps meaning "end of the free 14 days"; only
--     clinic_trial_ended() moves (trial_ends_at + 7 days). lib/trial.ts
--     TRIAL_GRACE_DAYS mirrors it.
--   Idempotent: safe to run twice.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.clinic_trial_ended(p_clinic_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinics
    WHERE id = p_clinic_id AND status = 'trial' AND trial_ends_at + interval '7 days' <= now()
  );
$$;
REVOKE ALL ON FUNCTION public.clinic_trial_ended(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clinic_trial_ended(UUID) TO anon, authenticated, service_role;
