-- =============================================================================
-- 014_care_services.sql — Software add-ons, Done-For-You setup services and
-- the schema for the clinical workflows that ship in later PRs.
--
--   * clinics: add-on flags (dispensary, custom templates, audit logs),
--     prepaid SMS credits, max_branches (was plan_max_branches(tier) only),
--     Rx branding (logo path, address, phone).
--   * clinic_members: doctor credentials (PRC, PTR, S2, specialty, signature).
--   * appointments: teleconsult, meeting link, paid flag, hold-docs-until-paid.
--   * medical_records.cert_code: MedCert verification code (QR).
--   * dispensary_batches / dispensary_sales: In-Clinic Dispensary add-on.
--   * upgrade_catalog: add-on and service codes with prices (mirrors
--     lib/plans.ts UPGRADE_CATALOG).
--   * clinic_addons: recurring add-ons a clinic pays for each month (MRR).
--   * clinic_upgrades: every applied add-on or service, idempotent per
--     invoice line.
--   * clinic_upgrade_requests: owners ask for an add-on from /app.
--   * sales_invoices / sales_invoice_items: quotes and invoices from the
--     VELTY Solutions team. One-time services never count toward MRR.
--   * sms_credit_ledger: every SMS credit top-up and spend.
--   * apply_clinic_upgrade(), remove_clinic_addon(), pay_sales_invoice():
--     service role only (the /admin control center after
--     requirePlatformAdmin()). request_clinic_upgrade(): clinic owners.
--   * update_clinic_site(): branch limit now reads clinics.max_branches.
--
-- Every statement is safe to run twice.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Columns on existing tables
-- -----------------------------------------------------------------------------
ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS has_dispensary BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS has_custom_templates BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS has_audit_logs BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS sms_credits_balance INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_branches INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS rx_logo_path TEXT,
  ADD COLUMN IF NOT EXISTS clinic_address TEXT,
  ADD COLUMN IF NOT EXISTS clinic_phone TEXT;

DO $$ BEGIN
  ALTER TABLE public.clinics ADD CONSTRAINT clinics_sms_credits_check CHECK (sms_credits_balance >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.clinics ADD CONSTRAINT clinics_max_branches_check CHECK (max_branches BETWEEN 1 AND 999);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.clinics ADD CONSTRAINT clinics_rx_branding_check CHECK (
    char_length(rx_logo_path) <= 300 AND char_length(clinic_address) <= 300 AND char_length(clinic_phone) <= 60
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Backfill: every clinic keeps at least its package's branches.
UPDATE public.clinics SET max_branches = public.plan_max_branches(plan_tier)
WHERE max_branches < public.plan_max_branches(plan_tier);

ALTER TABLE public.clinic_members
  ADD COLUMN IF NOT EXISTS prc_number TEXT,
  ADD COLUMN IF NOT EXISTS ptr_number TEXT,
  ADD COLUMN IF NOT EXISTS s2_number TEXT,
  ADD COLUMN IF NOT EXISTS specialty TEXT,
  ADD COLUMN IF NOT EXISTS signature_path TEXT;
DO $$ BEGIN
  ALTER TABLE public.clinic_members ADD CONSTRAINT clinic_members_credentials_check CHECK (
    char_length(prc_number) <= 20 AND char_length(ptr_number) <= 30 AND char_length(s2_number) <= 30
    AND char_length(specialty) <= 80 AND char_length(signature_path) <= 300
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS consult_type TEXT NOT NULL DEFAULT 'in_person',
  ADD COLUMN IF NOT EXISTS meeting_url TEXT,
  ADD COLUMN IF NOT EXISTS is_paid BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS release_docs_on_payment BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS payment_proof_path TEXT;
DO $$ BEGIN
  ALTER TABLE public.appointments ADD CONSTRAINT appointments_consult_type_check
    CHECK (consult_type IN ('in_person', 'teleconsult'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  -- Only https links (Google Meet, Zoom and the like); never javascript: or data:.
  ALTER TABLE public.appointments ADD CONSTRAINT appointments_meeting_url_check
    CHECK (meeting_url IS NULL OR (meeting_url ~ '^https://' AND char_length(meeting_url) <= 500));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.medical_records
  ADD COLUMN IF NOT EXISTS cert_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_medical_records_cert_code
  ON public.medical_records(cert_code) WHERE cert_code IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. In-Clinic Dispensary tables (UI ships in a later PR)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dispensary_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  medicine_name TEXT NOT NULL CHECK (char_length(medicine_name) BETWEEN 1 AND 120),
  generic_name TEXT CHECK (char_length(generic_name) <= 120),
  lot_number TEXT CHECK (char_length(lot_number) <= 60),
  expiry_date DATE,
  boxes_in_stock INT NOT NULL DEFAULT 0 CHECK (boxes_in_stock >= 0),
  tablets_per_box INT NOT NULL DEFAULT 1 CHECK (tablets_per_box BETWEEN 1 AND 10000),
  loose_tablets INT NOT NULL DEFAULT 0 CHECK (loose_tablets >= 0),
  price_per_tablet NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (price_per_tablet >= 0),
  is_vat_exempt_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dispensary_batches_fefo
  ON public.dispensary_batches(clinic_id, medicine_name, expiry_date);

CREATE TABLE IF NOT EXISTS public.dispensary_sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  patient_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
  consultation_id UUID REFERENCES public.appointments(id) ON DELETE SET NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array'),
  subtotal NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_type TEXT NOT NULL DEFAULT 'none' CHECK (discount_type IN ('none', 'senior_citizen', 'pwd')),
  vat_exempt_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (vat_exempt_amount >= 0),
  discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  total_payable NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (total_payable >= 0),
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dispensary_sales_clinic
  ON public.dispensary_sales(clinic_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.clinic_has_dispensary(target_clinic_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.clinics WHERE id = target_clinic_id AND has_dispensary);
$$;
REVOKE ALL ON FUNCTION public.clinic_has_dispensary(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clinic_has_dispensary(UUID) TO authenticated, service_role;

-- Specialty SOAP templates: the add-on, or Package B/C.
CREATE OR REPLACE FUNCTION public.clinic_has_templates(target_clinic_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinics
    WHERE id = target_clinic_id AND (has_custom_templates OR plan_tier IN ('B', 'C'))
  );
$$;
REVOKE ALL ON FUNCTION public.clinic_has_templates(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clinic_has_templates(UUID) TO authenticated, service_role;

ALTER TABLE public.dispensary_batches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read dispensary stock" ON public.dispensary_batches;
CREATE POLICY "Members read dispensary stock" ON public.dispensary_batches
  FOR SELECT TO authenticated
  USING (public.is_clinic_member(clinic_id) AND public.clinic_has_dispensary(clinic_id));
DROP POLICY IF EXISTS "Members manage dispensary stock" ON public.dispensary_batches;
CREATE POLICY "Members manage dispensary stock" ON public.dispensary_batches
  FOR INSERT TO authenticated
  WITH CHECK (public.is_clinic_member(clinic_id) AND public.clinic_has_dispensary(clinic_id));
DROP POLICY IF EXISTS "Members update dispensary stock" ON public.dispensary_batches;
CREATE POLICY "Members update dispensary stock" ON public.dispensary_batches
  FOR UPDATE TO authenticated
  USING (public.is_clinic_member(clinic_id) AND public.clinic_has_dispensary(clinic_id))
  WITH CHECK (public.is_clinic_member(clinic_id) AND public.clinic_has_dispensary(clinic_id));
-- No DELETE: stock is zeroed, never removed, so sales keep their history.

ALTER TABLE public.dispensary_sales ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read dispensary sales" ON public.dispensary_sales;
CREATE POLICY "Members read dispensary sales" ON public.dispensary_sales
  FOR SELECT TO authenticated
  USING (public.is_clinic_member(clinic_id) AND public.clinic_has_dispensary(clinic_id));
-- No write policies: sales are recorded by a SECURITY DEFINER function that
-- deducts FEFO stock and does the Senior/PWD math (later PR).

-- -----------------------------------------------------------------------------
-- 3. Catalog of add-ons and Done-For-You services
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.upgrade_catalog (
  code TEXT PRIMARY KEY CHECK (code ~ '^(addon|service)_[a-z0-9_]+$'),
  name TEXT NOT NULL,
  billing_type TEXT NOT NULL CHECK (billing_type IN ('recurring', 'prepaid', 'one_time')),
  price_php NUMERIC(10,2) NOT NULL CHECK (price_php >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0
);
INSERT INTO public.upgrade_catalog (code, name, billing_type, price_php, sort_order) VALUES
  ('addon_dispensary',       'In-Clinic Dispensary & Medicine Inventory',      'recurring', 490,  10),
  ('addon_custom_templates', 'Specialty SOAP Templates',                       'recurring', 249,  20),
  ('addon_audit_logs',       'RA 10173 Privacy & Audit Log',                   'recurring', 290,  30),
  ('addon_sms_500',          '500 SMS Reminder Credits',                       'prepaid',   500,  40),
  ('addon_extra_doctor',     'Extra Doctor Seat',                              'recurring', 390,  50),
  ('addon_extra_branch',     'Extra Branch',                                   'recurring', 490,  60),
  ('addon_storage_25gb',     'Extra 25 GB Storage',                            'recurring', 290,  70),
  ('service_setup_branding', 'Clinic Portal & Branding Setup',                 'one_time',  2500, 110),
  ('service_data_encoding',  'Paper-to-Cloud Patient Encoding (100–300 records)', 'one_time', 1500, 120),
  ('service_social_booking', 'Facebook "Book Now" & Google Maps Setup',        'one_time',  1000, 130),
  ('service_privacy_kit',    'RA 10173 Clinic Privacy Starter Kit',            'one_time',  1000, 140),
  ('service_staff_training', 'Staff & Secretary Training Session',             'one_time',  1000, 150)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name, billing_type = EXCLUDED.billing_type,
  price_php = EXCLUDED.price_php, sort_order = EXCLUDED.sort_order;

ALTER TABLE public.upgrade_catalog ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone signed in reads the catalog" ON public.upgrade_catalog;
CREATE POLICY "Anyone signed in reads the catalog" ON public.upgrade_catalog
  FOR SELECT TO authenticated USING (TRUE);

-- -----------------------------------------------------------------------------
-- 4. Invoices and quotes (platform only; owners read their own invoices)
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.sales_invoice_seq;

CREATE TABLE IF NOT EXISTS public.sales_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no TEXT NOT NULL UNIQUE
    DEFAULT ('VS-' || to_char(NOW() AT TIME ZONE 'Asia/Manila', 'YYYY') || '-' || lpad(nextval('public.sales_invoice_seq')::text, 5, '0')),
  kind TEXT NOT NULL DEFAULT 'invoice' CHECK (kind IN ('quote', 'invoice')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'paid', 'void')),
  clinic_id UUID REFERENCES public.clinics(id) ON DELETE SET NULL,
  lead_id UUID REFERENCES public.sales_leads(id) ON DELETE SET NULL,
  bill_to_name TEXT NOT NULL CHECK (char_length(bill_to_name) BETWEEN 1 AND 160),
  notes TEXT CHECK (char_length(notes) <= 2000),
  payment_reference TEXT CHECK (char_length(payment_reference) <= 120),
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ,
  voided_at TIMESTAMPTZ,
  CHECK ((status = 'paid') = (paid_at IS NOT NULL)),
  CHECK (kind = 'invoice' OR status <> 'paid')
);
CREATE INDEX IF NOT EXISTS idx_sales_invoices_clinic ON public.sales_invoices(clinic_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.sales_invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES public.sales_invoices(id) ON DELETE CASCADE,
  code TEXT REFERENCES public.upgrade_catalog(code),
  description TEXT NOT NULL CHECK (char_length(description) BETWEEN 1 AND 200),
  billing_type TEXT NOT NULL CHECK (billing_type IN ('subscription', 'recurring', 'prepaid', 'one_time')),
  quantity INT NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 1000),
  unit_price_php NUMERIC(10,2) NOT NULL CHECK (unit_price_php >= 0),
  amount_php NUMERIC(12,2) GENERATED ALWAYS AS (quantity * unit_price_php) STORED,
  -- FALSE for renewal lines: paying them must not add another seat or branch.
  apply_on_payment BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sales_invoice_items_invoice ON public.sales_invoice_items(invoice_id);

ALTER TABLE public.sales_invoices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owners read clinic invoices" ON public.sales_invoices;
CREATE POLICY "Owners read clinic invoices" ON public.sales_invoices
  FOR SELECT TO authenticated
  USING (kind = 'invoice' AND status IN ('sent', 'paid') AND clinic_id IS NOT NULL AND public.is_clinic_owner(clinic_id));
ALTER TABLE public.sales_invoice_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owners read clinic invoice items" ON public.sales_invoice_items;
CREATE POLICY "Owners read clinic invoice items" ON public.sales_invoice_items
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.sales_invoices i
    WHERE i.id = invoice_id AND i.kind = 'invoice' AND i.status IN ('sent', 'paid')
      AND i.clinic_id IS NOT NULL AND public.is_clinic_owner(i.clinic_id)
  ));
-- No write policies: the control center writes with the service role.

-- -----------------------------------------------------------------------------
-- 5. Active add-ons, applied upgrades, owner requests, SMS credit ledger
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clinic_addons (
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  code TEXT NOT NULL REFERENCES public.upgrade_catalog(code),
  quantity INT NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  monthly_price_php NUMERIC(10,2) NOT NULL CHECK (monthly_price_php >= 0),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (clinic_id, code)
);

CREATE TABLE IF NOT EXISTS public.clinic_upgrades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  code TEXT NOT NULL REFERENCES public.upgrade_catalog(code),
  action TEXT NOT NULL DEFAULT 'applied' CHECK (action IN ('applied', 'removed')),
  quantity INT NOT NULL CHECK (quantity BETWEEN 1 AND 1000),
  billing_type TEXT NOT NULL CHECK (billing_type IN ('recurring', 'prepaid', 'one_time')),
  amount_php NUMERIC(12,2) NOT NULL DEFAULT 0,
  invoice_item_id UUID UNIQUE REFERENCES public.sales_invoice_items(id) ON DELETE SET NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  applied_by UUID REFERENCES auth.users(id),
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_clinic_upgrades_clinic ON public.clinic_upgrades(clinic_id, applied_at DESC);

CREATE TABLE IF NOT EXISTS public.clinic_upgrade_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  code TEXT NOT NULL REFERENCES public.upgrade_catalog(code),
  quantity INT NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 20),
  note TEXT CHECK (char_length(note) <= 500),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'applied', 'declined')),
  requested_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_upgrade_requests_open
  ON public.clinic_upgrade_requests(clinic_id, code) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS public.sms_credit_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  delta INT NOT NULL CHECK (delta <> 0),
  balance_after INT NOT NULL CHECK (balance_after >= 0),
  reason TEXT NOT NULL CHECK (reason IN ('top_up', 'reminder', 'confirmation', 'adjustment')),
  appointment_id UUID REFERENCES public.appointments(id) ON DELETE SET NULL,
  upgrade_id UUID REFERENCES public.clinic_upgrades(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sms_credit_ledger_clinic ON public.sms_credit_ledger(clinic_id, created_at DESC);

ALTER TABLE public.clinic_addons ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read clinic add-ons" ON public.clinic_addons;
CREATE POLICY "Members read clinic add-ons" ON public.clinic_addons
  FOR SELECT TO authenticated USING (public.is_clinic_member(clinic_id));

ALTER TABLE public.clinic_upgrades ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owners read clinic upgrades" ON public.clinic_upgrades;
CREATE POLICY "Owners read clinic upgrades" ON public.clinic_upgrades
  FOR SELECT TO authenticated USING (public.is_clinic_owner(clinic_id));

ALTER TABLE public.clinic_upgrade_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owners read upgrade requests" ON public.clinic_upgrade_requests;
CREATE POLICY "Owners read upgrade requests" ON public.clinic_upgrade_requests
  FOR SELECT TO authenticated USING (public.is_clinic_owner(clinic_id));
-- Owners write through request_clinic_upgrade(); the platform resolves.

ALTER TABLE public.sms_credit_ledger ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owners read SMS credit ledger" ON public.sms_credit_ledger;
CREATE POLICY "Owners read SMS credit ledger" ON public.sms_credit_ledger
  FOR SELECT TO authenticated USING (public.is_clinic_owner(clinic_id));

-- max_branches follows the package: a new clinic starts at its package's
-- branches, and a package change resets it to the new package's branches plus
-- any Extra Branch add-ons the clinic pays for.
CREATE OR REPLACE FUNCTION public.sync_clinic_max_branches()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.max_branches := greatest(coalesce(NEW.max_branches, 1), public.plan_max_branches(NEW.plan_tier));
  ELSIF NEW.plan_tier IS DISTINCT FROM OLD.plan_tier THEN
    NEW.max_branches := least(999, public.plan_max_branches(NEW.plan_tier) + coalesce((
      SELECT quantity FROM public.clinic_addons WHERE clinic_id = NEW.id AND code = 'addon_extra_branch'
    ), 0));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_sync_clinic_max_branches ON public.clinics;
CREATE TRIGGER trg_sync_clinic_max_branches
  BEFORE INSERT OR UPDATE OF plan_tier ON public.clinics
  FOR EACH ROW EXECUTE FUNCTION public.sync_clinic_max_branches();

-- -----------------------------------------------------------------------------
-- 6. apply_clinic_upgrade(): service role only
--   Recurring add-ons switch a flag on or raise a limit and are kept in
--   clinic_addons (MRR). SMS credits add to the balance (no expiry).
--   Done-For-You services are logged one-time and change nothing on the clinic.
--   With p_invoice_item_id, a second call for the same line returns the first
--   result instead of applying twice.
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

  v_is_flag := p_code IN ('addon_dispensary', 'addon_custom_templates', 'addon_audit_logs');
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

-- Stops a recurring add-on (or some of its seats/branches/storage). Refuses
-- when the clinic is still using what would be taken away.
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
  IF p_code IN ('addon_dispensary', 'addon_custom_templates', 'addon_audit_logs') THEN v_qty := 1; END IF;
  IF v_qty < 1 OR v_qty > v_addon.quantity THEN RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = '22023'; END IF;

  CASE p_code
    WHEN 'addon_dispensary' THEN UPDATE public.clinics SET has_dispensary = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_custom_templates' THEN UPDATE public.clinics SET has_custom_templates = FALSE WHERE id = p_clinic_id;
    WHEN 'addon_audit_logs' THEN UPDATE public.clinics SET has_audit_logs = FALSE WHERE id = p_clinic_id;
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

-- Marks an invoice paid and applies every catalog line meant to apply, in one
-- transaction. Safe to call again: already-applied lines are skipped.
CREATE OR REPLACE FUNCTION public.pay_sales_invoice(
  p_invoice_id UUID,
  p_reference TEXT DEFAULT NULL,
  p_actor UUID DEFAULT NULL
) RETURNS public.sales_invoices
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_invoice public.sales_invoices;
  v_line public.sales_invoice_items;
BEGIN
  SELECT * INTO v_invoice FROM public.sales_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = '22023'; END IF;
  IF v_invoice.kind <> 'invoice' OR v_invoice.status = 'void' THEN
    RAISE EXCEPTION 'not_payable' USING ERRCODE = '22023';
  END IF;

  IF v_invoice.clinic_id IS NOT NULL THEN
    FOR v_line IN
      SELECT * FROM public.sales_invoice_items
      WHERE invoice_id = p_invoice_id AND code IS NOT NULL AND apply_on_payment
      ORDER BY sort_order, id
    LOOP
      PERFORM public.apply_clinic_upgrade(v_invoice.clinic_id, v_line.code, v_line.quantity, v_line.id, p_actor);
    END LOOP;
  ELSIF EXISTS (SELECT 1 FROM public.sales_invoice_items WHERE invoice_id = p_invoice_id AND code IS NOT NULL AND apply_on_payment) THEN
    RAISE EXCEPTION 'clinic_required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.sales_invoices
  SET status = 'paid', paid_at = coalesce(paid_at, NOW()),
      payment_reference = coalesce(nullif(btrim(coalesce(p_reference, '')), ''), payment_reference)
  WHERE id = p_invoice_id
  RETURNING * INTO v_invoice;
  RETURN v_invoice;
END;
$$;
REVOKE ALL ON FUNCTION public.pay_sales_invoice(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pay_sales_invoice(UUID, TEXT, UUID) TO service_role;

-- Owners ask for an add-on or service from the Upgrade Modal in /app.
-- One open request per code; asking again updates it.
CREATE OR REPLACE FUNCTION public.request_clinic_upgrade(
  p_clinic_id UUID,
  p_code TEXT,
  p_quantity INT DEFAULT 1,
  p_note TEXT DEFAULT NULL
) RETURNS public.clinic_upgrade_requests
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
DECLARE
  v_request public.clinic_upgrade_requests;
  v_note TEXT := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  IF NOT public.is_clinic_owner(p_clinic_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.upgrade_catalog WHERE code = p_code AND is_active) THEN
    RAISE EXCEPTION 'unknown_code' USING ERRCODE = '22023';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 20 THEN
    RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) > 500 THEN RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.clinic_upgrade_requests AS r (clinic_id, code, quantity, note, requested_by)
  VALUES (p_clinic_id, p_code, p_quantity, v_note, auth.uid())
  ON CONFLICT (clinic_id, code) WHERE status = 'open' DO UPDATE SET
    quantity = EXCLUDED.quantity, note = EXCLUDED.note, requested_by = EXCLUDED.requested_by, created_at = NOW()
  RETURNING * INTO v_request;

  INSERT INTO public.audit_logs (clinic_id, actor_id, action, target_table, target_id, details)
  VALUES (p_clinic_id, auth.uid(), 'clinic.upgrade_requested', 'clinic_upgrade_requests', v_request.id,
          jsonb_build_object('code', p_code, 'quantity', p_quantity));
  RETURN v_request;
END;
$$;
REVOKE ALL ON FUNCTION public.request_clinic_upgrade(UUID, TEXT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_clinic_upgrade(UUID, TEXT, INT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. update_clinic_site: the branch limit is clinics.max_branches now (013's
--    version otherwise unchanged).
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
  IF v_branches > greatest(v_clinic.max_branches, 1) THEN
    RAISE EXCEPTION 'branch_limit';
  END IF;
  IF v_doctors > v_clinic.max_doctors THEN
    RAISE EXCEPTION 'doctor_limit';
  END IF;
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
