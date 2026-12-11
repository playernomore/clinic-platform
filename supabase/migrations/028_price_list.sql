-- 028: one price list for every VELTY app, edited in the Control Panel
-- (/admin/plans). The Clinic app bills from it; the Photo Studio app, the
-- Business app and veltysolutions.com read it from the public feed
-- GET /api/public/prices. Starting values = the 2026-12-10 rate card.
--
-- Prices are public (they are on the website), so anyone may read them.
-- Only the service role (Control Panel, after requirePlatformAdmin) writes.
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.app_prices (
  product TEXT NOT NULL CHECK (product IN ('care', 'studio', 'erp')),
  tier TEXT NOT NULL CHECK (tier IN ('A', 'B', 'C', 'starter', 'growth', 'scale')),
  monthly_php INTEGER NOT NULL CHECK (monthly_php BETWEEN 1 AND 1000000),
  -- Per month when billed yearly.
  annual_monthly_php INTEGER NOT NULL CHECK (annual_monthly_php BETWEEN 1 AND 1000000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT,
  PRIMARY KEY (product, tier)
);

CREATE TABLE IF NOT EXISTS public.app_price_changes (
  id BIGSERIAL PRIMARY KEY,
  product TEXT NOT NULL,
  tier TEXT NOT NULL,
  old_monthly_php INTEGER,
  new_monthly_php INTEGER NOT NULL,
  old_annual_monthly_php INTEGER,
  new_annual_monthly_php INTEGER NOT NULL,
  changed_by TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.app_prices (product, tier, monthly_php, annual_monthly_php) VALUES
  ('care', 'A', 1490, 1265), ('care', 'B', 4990, 4240), ('care', 'C', 9990, 8490),
  ('studio', 'A', 590, 500), ('studio', 'B', 1290, 1095), ('studio', 'C', 2490, 2115),
  ('erp', 'starter', 1490, 1265), ('erp', 'growth', 3490, 2965), ('erp', 'scale', 7490, 6365)
ON CONFLICT (product, tier) DO NOTHING;

ALTER TABLE public.app_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_price_changes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone reads prices" ON public.app_prices;
CREATE POLICY "Anyone reads prices" ON public.app_prices FOR SELECT TO anon, authenticated USING (true);
-- app_price_changes: no policies, service role only.

-- Add-ons and done-for-you services, per app ('all' = every app). Rows whose
-- code is in upgrade_catalog (014) are copied there on save, so the Clinic
-- app's invoices and add-on billing use the same price.
CREATE TABLE IF NOT EXISTS public.app_addon_prices (
  product TEXT NOT NULL CHECK (product IN ('care', 'studio', 'erp', 'all')),
  code TEXT NOT NULL CHECK (code ~ '^[a-z0-9_]{2,60}$'),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  note TEXT CHECK (char_length(note) <= 200),
  billing TEXT NOT NULL CHECK (billing IN ('monthly', 'prepaid', 'one_time')),
  price_php INTEGER NOT NULL CHECK (price_php BETWEEN 0 AND 1000000),
  -- Upper end of a range ("₱2,500 – ₱3,000"); null for one price.
  price_max_php INTEGER CHECK (price_max_php IS NULL OR price_max_php BETWEEN 0 AND 1000000),
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT,
  PRIMARY KEY (product, code)
);

INSERT INTO public.app_addon_prices (product, code, name, note, billing, price_php, price_max_php, sort_order) VALUES
  ('care', 'addon_dispensary', 'In-clinic dispensary and medicine inventory', 'First-expiry-first-out stock for your clinic pharmacy', 'monthly', 490, NULL, 10),
  ('care', 'addon_custom_templates', 'Specialty SOAP and custom Rx templates', 'Notes and prescriptions made for your specialty', 'monthly', 249, NULL, 20),
  ('care', 'addon_extra_doctor', 'Extra reliever doctor seat', NULL, 'monthly', 390, NULL, 30),
  ('care', 'addon_storage_25gb', 'Extra 25 GB storage', NULL, 'monthly', 290, NULL, 40),
  ('care', 'addon_sms_500', '500 SMS reminders', 'Prepaid credits that never expire', 'prepaid', 500, NULL, 50),
  ('care', 'addon_extra_branch', 'Extra branch', NULL, 'monthly', 490, NULL, 60),
  ('care', 'addon_audit_logs', 'Privacy and audit log', 'Who viewed, edited, printed or downloaded each chart', 'monthly', 290, NULL, 70),
  ('care', 'reports', 'Reports', NULL, 'monthly', 990, NULL, 80),
  ('care', 'billing', 'Billing', NULL, 'monthly', 990, NULL, 90),
  ('studio', 'storage_100gb', 'Extra 100 GB gallery storage', NULL, 'monthly', 390, NULL, 10),
  ('studio', 'extra_photographer', 'Extra associate photographer seat', NULL, 'monthly', 290, NULL, 20),
  ('studio', 'sms_500', '500 SMS alerts', '"Gallery ready" and balance reminders, prepaid', 'prepaid', 500, NULL, 30),
  ('studio', 'reports', 'Reports', NULL, 'monthly', 990, NULL, 40),
  ('studio', 'billing', 'Billing ledger', NULL, 'monthly', 990, NULL, 50),
  ('erp', 'extra_user', 'Extra user', NULL, 'monthly', 290, NULL, 10),
  ('erp', 'extra_branch', 'Extra branch or warehouse', NULL, 'monthly', 1490, NULL, 20),
  ('erp', 'sms_500', '500 SMS reminders', 'Payment and delivery reminders, prepaid', 'prepaid', 500, NULL, 30),
  ('all', 'service_setup_branding', 'Portal and branding setup', NULL, 'one_time', 2500, 3000, 10),
  ('all', 'service_data_encoding', 'Paper-to-cloud data encoding', NULL, 'one_time', 1500, NULL, 20),
  ('all', 'service_social_booking', 'Facebook "Book Now" and Google Maps', NULL, 'one_time', 1000, NULL, 30),
  ('all', 'service_staff_training', 'Staff training', NULL, 'one_time', 1000, NULL, 40),
  ('all', 'service_privacy_kit', 'Data Privacy kit', NULL, 'one_time', 1000, NULL, 50)
ON CONFLICT (product, code) DO NOTHING;

ALTER TABLE public.app_addon_prices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone reads add-on prices" ON public.app_addon_prices;
CREATE POLICY "Anyone reads add-on prices" ON public.app_addon_prices FOR SELECT TO anon, authenticated USING (true);
