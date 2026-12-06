-- 011: Sales leads (mini CRM) for the VELTYCare team.
--   * sales_leads: "Book a demo" requests from the sales page and leads added by hand.
--   * sales_lead_notes: call/message/demo notes and status changes per lead.
--   * submit_sales_lead(): the only way the public form (anon) can write.
-- Leads are prospect contact details, never patient data. Only platform admins
-- see them, through the service role after is_platform_admin() (lib/admin/leads.ts);
-- anon and authenticated have no table access at all.
-- (009 = Billing add-on, 010 = booking limits.)

CREATE TABLE IF NOT EXISTS public.sales_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
  clinic_name TEXT NOT NULL CHECK (char_length(clinic_name) BETWEEN 2 AND 120),
  specialty TEXT CHECK (char_length(specialty) <= 40),
  city TEXT CHECK (char_length(city) <= 80),
  mobile TEXT CHECK (mobile ~ '^09[0-9]{9}$'),
  email TEXT CHECK (char_length(email) <= 160),
  doctors INT CHECK (doctors BETWEEN 0 AND 999),
  branches INT CHECK (branches BETWEEN 0 AND 999),
  message TEXT CHECK (char_length(message) <= 1000),
  interested_tier TEXT CHECK (interested_tier IN ('A', 'B', 'C')),
  source TEXT NOT NULL DEFAULT 'website' CHECK (source IN ('website', 'manual')),
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'contacted', 'demo_scheduled', 'demo_done', 'won', 'lost')),
  lost_reason TEXT CHECK (char_length(lost_reason) <= 200),
  next_follow_up_on DATE,
  converted_clinic_id UUID REFERENCES public.clinics(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_sales_leads_status ON public.sales_leads(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_leads_mobile ON public.sales_leads(mobile, created_at DESC);

CREATE TABLE IF NOT EXISTS public.sales_lead_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES public.sales_leads(id) ON DELETE CASCADE,
  author_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note', 'status', 'converted')),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sales_lead_notes_lead ON public.sales_lead_notes(lead_id, created_at DESC);

ALTER TABLE public.sales_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_lead_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_leads FROM anon, authenticated;
REVOKE ALL ON public.sales_lead_notes FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.touch_sales_lead() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS sales_leads_touch ON public.sales_leads;
CREATE TRIGGER sales_leads_touch BEFORE UPDATE ON public.sales_leads
  FOR EACH ROW EXECUTE FUNCTION public.touch_sales_lead();

-- Public "Book a demo" form. Returns the new lead id. At most 3 leads per
-- mobile number in 24 hours (error 'too_many'); bad input raises 'invalid'.
CREATE OR REPLACE FUNCTION public.submit_sales_lead(
  p_name TEXT,
  p_clinic_name TEXT,
  p_specialty TEXT,
  p_city TEXT,
  p_mobile TEXT,
  p_email TEXT DEFAULT NULL,
  p_doctors INT DEFAULT NULL,
  p_branches INT DEFAULT NULL,
  p_message TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id UUID;
  v_mobile TEXT := regexp_replace(coalesce(p_mobile, ''), '^(\+?63)', '0');
BEGIN
  IF char_length(btrim(coalesce(p_name, ''))) < 2 OR char_length(btrim(coalesce(p_clinic_name, ''))) < 2
     OR v_mobile !~ '^09[0-9]{9}$' THEN
    RAISE EXCEPTION 'invalid';
  END IF;
  IF (SELECT count(*) FROM sales_leads WHERE mobile = v_mobile AND created_at > NOW() - INTERVAL '24 hours') >= 3 THEN
    RAISE EXCEPTION 'too_many';
  END IF;
  INSERT INTO sales_leads (name, clinic_name, specialty, city, mobile, email, doctors, branches, message, source)
  VALUES (
    left(btrim(p_name), 100), left(btrim(p_clinic_name), 120), left(nullif(btrim(p_specialty), ''), 40),
    left(nullif(btrim(p_city), ''), 80), v_mobile, left(nullif(lower(btrim(p_email)), ''), 160),
    p_doctors, p_branches, left(nullif(btrim(p_message), ''), 1000), 'website'
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.submit_sales_lead(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INT, INT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_sales_lead(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, INT, INT, TEXT) TO anon, authenticated;
