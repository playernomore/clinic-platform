-- 023: package limits from the 2026-12-10 rate card.
--
--   * Growth (Package B): 5 doctors and 8 staff (was 5 staff). Existing
--     Growth clinics are raised to 8 staff; nobody loses seats.
--   * Scale (Package C): up to 3 branches (was unlimited). More branches are
--     sold as the Extra Branch add-on (addon_extra_branch, 490/mo).
--     Existing clinics keep their current max_branches: this migration does
--     not lower anyone. The new cap applies to new clinics and to package
--     changes (sync_clinic_max_branches in 014 adds any Extra Branch add-ons).
--
-- Mirrors lib/plans.ts. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.plan_max_branches(p_tier TEXT)
RETURNS INT LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE p_tier WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END;
$$;

UPDATE public.clinics SET max_staff = 8
WHERE plan_tier = 'B' AND max_staff < 8;
