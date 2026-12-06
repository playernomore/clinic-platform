-- 008: Reports page (clinic analytics).
--
--   * clinics.reports_addon_enabled: paid add-on for Package A/B, set by the
--     platform. Package C always has reports (no flag needed).
--   * clinic_has_reports(clinic): add-on on, or Package C.
--   * clinic_report(clinic, from, to, branch): one JSON document of
--     aggregates for /app/reports. Owners and doctors only (fee totals), and
--     only when the clinic has reports. Returns counts, never patient names.
--     Dates are Manila calendar days on scheduled_at.

ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS reports_addon_enabled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION public.clinic_has_reports(target_clinic_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinics
    WHERE id = target_clinic_id AND (plan_tier = 'C' OR reports_addon_enabled)
  );
$$;
GRANT EXECUTE ON FUNCTION public.clinic_has_reports(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.clinic_report(
  p_clinic_id UUID,
  p_from DATE,
  p_to DATE,
  p_branch TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_start TIMESTAMPTZ := p_from::timestamp AT TIME ZONE 'Asia/Manila';
  v_end TIMESTAMPTZ := (p_to + 1)::timestamp AT TIME ZONE 'Asia/Manila';
  v_branch TEXT := nullif(btrim(coalesce(p_branch, '')), '');
  v_result JSONB;
BEGIN
  IF NOT public.is_clinic_clinician(p_clinic_id) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF NOT public.clinic_has_reports(p_clinic_id) THEN RAISE EXCEPTION 'addon_required'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 366 THEN
    RAISE EXCEPTION 'invalid_range';
  END IF;

  WITH v AS (
    SELECT a.*,
      p.senior_pwd_id IS NOT NULL AS senior_pwd,
      (a.scheduled_at AT TIME ZONE 'Asia/Manila') AS local_at,
      NOT EXISTS (
        SELECT 1 FROM public.appointments e
        WHERE e.patient_id = a.patient_id AND e.scheduled_at < v_start
          AND e.status NOT IN ('cancelled')
      ) AS first_time
    FROM public.appointments a
    JOIN public.patients p ON p.id = a.patient_id
    WHERE a.clinic_id = p_clinic_id
      AND a.scheduled_at >= v_start AND a.scheduled_at < v_end
      AND (v_branch IS NULL OR a.branch_name = v_branch)
  ),
  seen AS (SELECT * FROM v WHERE status NOT IN ('cancelled', 'no_show'))
  SELECT jsonb_build_object(
    'totals', (SELECT jsonb_build_object(
        'visits', count(*),
        'completed', count(*) FILTER (WHERE status = 'completed'),
        'no_show', count(*) FILTER (WHERE status = 'no_show'),
        'cancelled', count(*) FILTER (WHERE status = 'cancelled'),
        'open', count(*) FILTER (WHERE status IN ('scheduled', 'waiting', 'in_consult')),
        'online', count(*) FILTER (WHERE visit_type = 'online_booking'),
        'walk_in', count(*) FILTER (WHERE visit_type = 'walk_in'),
        'unique_patients', count(DISTINCT patient_id),
        'new_patients', count(DISTINCT patient_id) FILTER (WHERE first_time),
        'senior_pwd', count(*) FILTER (WHERE senior_pwd AND status NOT IN ('cancelled', 'no_show')),
        'fee_total', coalesce(sum(fee_php) FILTER (WHERE status = 'completed'), 0),
        'fee_visits', count(*) FILTER (WHERE status = 'completed' AND fee_php IS NOT NULL)
      ) FROM v),
    'wait', (SELECT jsonb_build_object(
        'avg_wait_min', round(avg(extract(epoch FROM consult_started_at - checked_in_at) / 60)::numeric, 1),
        'max_wait_min', round(max(extract(epoch FROM consult_started_at - checked_in_at) / 60)::numeric, 1),
        'avg_consult_min', round(avg(extract(epoch FROM completed_at - consult_started_at) / 60)::numeric, 1)
      ) FROM seen
      WHERE checked_in_at IS NOT NULL AND consult_started_at IS NOT NULL AND consult_started_at >= checked_in_at),
    'by_day', coalesce((SELECT jsonb_agg(d ORDER BY d->>'date') FROM (
        SELECT jsonb_build_object('date', local_at::date, 'visits', count(*),
          'completed', count(*) FILTER (WHERE status = 'completed'),
          'no_show', count(*) FILTER (WHERE status = 'no_show')) AS d
        FROM v GROUP BY local_at::date) x), '[]'::jsonb),
    'by_hour', coalesce((SELECT jsonb_agg(h ORDER BY (h->>'hour')::int) FROM (
        SELECT jsonb_build_object('hour', extract(hour FROM local_at)::int, 'visits', count(*)) AS h
        FROM seen GROUP BY extract(hour FROM local_at)) x), '[]'::jsonb),
    'by_doctor', coalesce((SELECT jsonb_agg(r ORDER BY (r->>'visits')::int DESC) FROM (
        SELECT jsonb_build_object('name', coalesce(requested_doctor, 'Next available'), 'visits', count(*),
          'completed', count(*) FILTER (WHERE status = 'completed'),
          'no_show', count(*) FILTER (WHERE status = 'no_show')) AS r
        FROM v GROUP BY coalesce(requested_doctor, 'Next available')) x), '[]'::jsonb),
    'by_branch', coalesce((SELECT jsonb_agg(r ORDER BY (r->>'visits')::int DESC) FROM (
        SELECT jsonb_build_object('name', coalesce(branch_name, 'Main'), 'visits', count(*),
          'completed', count(*) FILTER (WHERE status = 'completed'),
          'no_show', count(*) FILTER (WHERE status = 'no_show'),
          'fee_total', coalesce(sum(fee_php) FILTER (WHERE status = 'completed'), 0)) AS r
        FROM v GROUP BY coalesce(branch_name, 'Main')) x), '[]'::jsonb),
    'by_payment', coalesce((SELECT jsonb_agg(r ORDER BY (r->>'visits')::int DESC) FROM (
        SELECT jsonb_build_object('name', coalesce(hmo_provider, 'Self-pay'), 'visits', count(*)) AS r
        FROM seen GROUP BY coalesce(hmo_provider, 'Self-pay')) x), '[]'::jsonb),
    'messages', coalesce((SELECT jsonb_agg(m) FROM (
        SELECT jsonb_build_object('kind', n.kind, 'channel', n.channel, 'status', n.status, 'count', count(*)) AS m
        FROM public.booking_notifications n
        JOIN v ON v.id = n.appointment_id
        GROUP BY n.kind, n.channel, n.status) x), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.clinic_report(UUID, DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clinic_report(UUID, DATE, DATE, TEXT) TO authenticated;
