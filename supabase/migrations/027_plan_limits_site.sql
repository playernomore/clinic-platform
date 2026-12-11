-- 027: plan limits that match veltysolutions.com/pricing (2026-12-11).
--
--   * Growth (B): 1 branch (was 2). Branches are a Scale feature on the
--     pricing page. Existing Growth clinics keep the branches they have now:
--     sync_clinic_max_branches (014) only resets max_branches when the plan
--     changes, so nobody is lowered by this migration.
--   * Starter (A) 1, Scale (C) 3: unchanged. Extra branches stay an add-on.
--
-- Mirrors lib/plans.ts. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.plan_max_branches(p_tier TEXT)
RETURNS INT LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE p_tier WHEN 'A' THEN 1 WHEN 'B' THEN 1 ELSE 3 END;
$$;
