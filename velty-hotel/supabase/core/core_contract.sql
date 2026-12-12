-- =============================================================================
-- VELTY Admin `core` contract, as VELTY Hotel (app_slug 'hotel') uses it.
--
-- VELTY Admin owns the `core` schema. VELTY Hotel only READS it, through the
-- functions below, plus one write that goes through Admin's own function
-- (core.submit_payment_proof). Hotel never touches core tables directly.
--
-- This file exists because `core` is not in this repository yet. Run it BEFORE
-- the hotel migrations. It only creates what is MISSING: tables use IF NOT
-- EXISTS and every function is created only when no function with that name
-- and signature exists yet, so VELTY Admin's real versions are never replaced.
-- When Admin ships its own core migrations, they win and this file becomes a
-- no-op. NAMES ARE ASSUMED until the master playbook confirms them.
--
--   core.tenants            one row per VELTY customer account
--   core.tenant_members     who belongs to which tenant (owner / admin / staff)
--   core.subscriptions      one row per tenant + app: tier A/B/C, cycle,
--                           status, paid_until, add-ons
--   core.payment_proofs     QR Ph / GCash / bank proofs, verified by VELTY Admin
--
--   core.current_tenant_ids()                 uuid[] for auth.uid()
--   core.tenant_subscription(tenant, app)     tier, cycle, status, paid_until, add_ons
--   core.plan_limits(app, tier)               jsonb caps + features per package
--   core.submit_payment_proof(...)            uuid (service role only)
--   core.list_payment_proofs(tenant, app)     recent proofs (service role only)
--
-- Idempotent: safe to run twice.
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS core;

CREATE TABLE IF NOT EXISTS core.tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS core.tenant_members (
  tenant_id UUID NOT NULL REFERENCES core.tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'staff')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS core.subscriptions (
  tenant_id UUID NOT NULL REFERENCES core.tenants(id) ON DELETE CASCADE,
  app_slug TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'A' CHECK (tier IN ('A', 'B', 'C')),
  billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'annual')),
  status TEXT NOT NULL DEFAULT 'trial' CHECK (status IN ('trial', 'active', 'grace', 'suspended')),
  paid_until TIMESTAMPTZ,
  -- e.g. {"ical_sync": true, "dot_reports": true, "extra_room_blocks": 1}
  add_ons JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, app_slug)
);

CREATE TABLE IF NOT EXISTS core.payment_proofs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES core.tenants(id) ON DELETE CASCADE,
  app_slug TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('A', 'B', 'C')),
  billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'annual')),
  amount_php NUMERIC(10,2) NOT NULL CHECK (amount_php > 0 AND amount_php <= 1000000),
  method TEXT NOT NULL CHECK (method IN ('gcash', 'qr_ph', 'maya', 'bank', 'cash')),
  reference TEXT CHECK (char_length(reference) <= 80),
  proof_r2_bucket TEXT NOT NULL,
  proof_r2_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note TEXT CHECK (char_length(review_note) <= 300),
  submitted_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_core_payment_proofs_tenant ON core.payment_proofs(tenant_id, app_slug, created_at DESC);

ALTER TABLE core.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.tenant_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.payment_proofs ENABLE ROW LEVEL SECURITY;

-- Functions: created only where missing (VELTY Admin's own versions win).
DO $do$
BEGIN
  IF to_regprocedure('core.current_tenant_ids()') IS NULL THEN
    EXECUTE $f$
      CREATE FUNCTION core.current_tenant_ids() RETURNS UUID[]
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = core, pg_temp AS $b$
        SELECT coalesce(array_agg(tenant_id), '{}') FROM core.tenant_members WHERE user_id = auth.uid();
      $b$ $f$;
  END IF;

  IF to_regprocedure('core.tenant_subscription(uuid, text)') IS NULL THEN
    EXECUTE $f$
      CREATE FUNCTION core.tenant_subscription(p_tenant_id UUID, p_app_slug TEXT)
      RETURNS TABLE (tier TEXT, billing_cycle TEXT, status TEXT, paid_until TIMESTAMPTZ, add_ons JSONB)
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = core, pg_temp AS $b$
        SELECT s.tier, s.billing_cycle, s.status, s.paid_until, s.add_ons
          FROM core.subscriptions s WHERE s.tenant_id = p_tenant_id AND s.app_slug = p_app_slug;
      $b$ $f$;
  END IF;

  -- VELTY Hotel packages (restructure spec, 2026-12-11).
  IF to_regprocedure('core.plan_limits(text, text)') IS NULL THEN
    EXECUTE $f$
      CREATE FUNCTION core.plan_limits(p_app_slug TEXT, p_tier TEXT) RETURNS JSONB
      LANGUAGE sql IMMUTABLE AS $b$
        SELECT CASE WHEN p_app_slug <> 'hotel' THEN NULL ELSE
          CASE p_tier
            WHEN 'A' THEN '{"max_rooms": 8,  "max_desk_seats": 2,    "max_properties": 1, "storage_gb": 15,
                            "ical_sync": false, "dot_reports": false, "lgu_reports": false,
                            "folio_dine_sync": false, "drive_backup": "none"}'::jsonb
            WHEN 'B' THEN '{"max_rooms": 25, "max_desk_seats": null, "max_properties": 1, "storage_gb": 50,
                            "ical_sync": true,  "dot_reports": false, "lgu_reports": false,
                            "folio_dine_sync": true,  "drive_backup": "daily"}'::jsonb
            WHEN 'C' THEN '{"max_rooms": 75, "max_desk_seats": null, "max_properties": 2, "storage_gb": 150,
                            "ical_sync": true,  "dot_reports": true,  "lgu_reports": true,
                            "folio_dine_sync": true,  "drive_backup": "realtime"}'::jsonb
          END END;
      $b$ $f$;
  END IF;

  IF to_regprocedure('core.submit_payment_proof(uuid, text, text, text, numeric, text, text, text, text, uuid)') IS NULL THEN
    EXECUTE $f$
      CREATE FUNCTION core.submit_payment_proof(
        p_tenant_id UUID, p_app_slug TEXT, p_tier TEXT, p_billing_cycle TEXT, p_amount_php NUMERIC,
        p_method TEXT, p_reference TEXT, p_proof_r2_bucket TEXT, p_proof_r2_key TEXT, p_submitted_by UUID
      ) RETURNS UUID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = core, pg_temp AS $b$
      DECLARE v_id UUID;
      BEGIN
        INSERT INTO core.payment_proofs (tenant_id, app_slug, tier, billing_cycle, amount_php, method, reference,
                                         proof_r2_bucket, proof_r2_key, submitted_by)
        VALUES (p_tenant_id, p_app_slug, p_tier, p_billing_cycle, round(p_amount_php, 2), p_method,
                nullif(btrim(coalesce(p_reference, '')), ''), p_proof_r2_bucket, p_proof_r2_key, p_submitted_by)
        RETURNING id INTO v_id;
        RETURN v_id;
      END $b$ $f$;
    EXECUTE 'REVOKE ALL ON FUNCTION core.submit_payment_proof(uuid, text, text, text, numeric, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated';
  END IF;

  IF to_regprocedure('core.list_payment_proofs(uuid, text)') IS NULL THEN
    EXECUTE $f$
      CREATE FUNCTION core.list_payment_proofs(p_tenant_id UUID, p_app_slug TEXT)
      RETURNS TABLE (id UUID, tier TEXT, billing_cycle TEXT, amount_php NUMERIC, method TEXT, reference TEXT,
                     status TEXT, review_note TEXT, created_at TIMESTAMPTZ, reviewed_at TIMESTAMPTZ)
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = core, pg_temp AS $b$
        SELECT p.id, p.tier, p.billing_cycle, p.amount_php, p.method, p.reference, p.status, p.review_note,
               p.created_at, p.reviewed_at
          FROM core.payment_proofs p
         WHERE p.tenant_id = p_tenant_id AND p.app_slug = p_app_slug
         ORDER BY p.created_at DESC LIMIT 12;
      $b$ $f$;
    EXECUTE 'REVOKE ALL ON FUNCTION core.list_payment_proofs(uuid, text) FROM PUBLIC, anon, authenticated';
  END IF;
END $do$;

GRANT USAGE ON SCHEMA core TO authenticated, service_role;
