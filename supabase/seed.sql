-- =============================================================================
-- seed.sql — Demo tenants for the Sales Demo Bar (Package A, B, C)
-- All people, clinics and patients below are FICTIONAL demo data.
-- Demo logins (local / demo environments only — change before any shared use):
--   owner-a@demo.clinic.test, owner-b@demo.clinic.test, owner-c@demo.clinic.test
--   sales@demo.clinic.test  (owner of all three, for live switching in /app)
--   Password for all: DemoClinic2026!
-- Keep IDs and theme_config in sync with lib/demo-tenants.ts.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Clinics
-- -----------------------------------------------------------------------------
INSERT INTO public.clinics
  (id, slug, custom_domain, name, plan_tier, max_doctors, max_staff, storage_quota_bytes, storage_used_bytes, drive_sync_enabled, theme_config)
VALUES
  (
    'a0000000-0000-4000-8000-00000000000a', 'demo-tier-a', NULL,
    'Santos OB-GYN Clinic', 'A', 1, 2, 16106127360, 1288490188, FALSE,
    '{
      "specialty": "Obstetrics & Gynecology",
      "tagline": "Gentle, personal care for every stage of motherhood.",
      "primaryColor": "#be185d",
      "accentColor": "#fdf2f8",
      "city": "Quezon City",
      "hours": [{"days": "Mon–Fri", "time": "9:00 AM – 5:00 PM"}, {"days": "Sat", "time": "9:00 AM – 12:00 NN"}],
      "hmos": ["Maxicare", "Intellicare"],
      "doctors": [{"name": "Dra. Maria Santos", "title": "OB-GYN, FPOGS"}],
      "branches": [{"name": "Main Clinic", "address": "Quezon City"}]
    }'::jsonb
  ),
  (
    'b0000000-0000-4000-8000-00000000000b', 'demo-tier-b', NULL,
    'Bayanihan Pediatrics & Family Clinic', 'B', 5, 5, 53687091200, 9663676416, TRUE,
    '{
      "specialty": "Pediatrics & Family Medicine",
      "tagline": "Growing healthy Filipino families, one check-up at a time.",
      "primaryColor": "#0f766e",
      "accentColor": "#f0fdfa",
      "city": "Pasig City",
      "hours": [{"days": "Mon–Sat", "time": "8:00 AM – 6:00 PM"}],
      "hmos": ["Maxicare", "Intellicare", "MediCard", "PhilCare"],
      "doctors": [
        {"name": "Dr. Jose Reyes", "title": "Pediatrician, FPPS"},
        {"name": "Dra. Ana Cruz", "title": "Family Medicine"},
        {"name": "Dr. Paolo Lim", "title": "Pediatric Pulmonology"}
      ],
      "branches": [{"name": "Kapitolyo", "address": "Pasig City"}, {"name": "Ortigas", "address": "Pasig City"}]
    }'::jsonb
  ),
  (
    'c0000000-0000-4000-8000-00000000000c', 'demo-tier-c', NULL,
    'Luzon Polyclinic Group', 'C', 999, 999, 161061273600, 45097156608, TRUE,
    '{
      "specialty": "Multi-specialty Polyclinic",
      "tagline": "Specialist care across Luzon, all under one patient record.",
      "primaryColor": "#1d4ed8",
      "accentColor": "#eff6ff",
      "city": "Metro Manila & Central Luzon",
      "hours": [{"days": "Mon–Sun", "time": "7:00 AM – 9:00 PM"}],
      "hmos": ["Maxicare", "Intellicare", "MediCard", "PhilCare", "Cocolife", "ValuCare"],
      "doctors": [
        {"name": "Dr. Ramon Garcia", "title": "Internal Medicine"},
        {"name": "Dra. Liza Mendoza", "title": "Dermatology"},
        {"name": "Dr. Carlo Bautista", "title": "Orthopedics"},
        {"name": "Dra. Grace Tan", "title": "Dentistry"}
      ],
      "branches": [
        {"name": "Makati", "address": "Makati City"},
        {"name": "Alabang", "address": "Muntinlupa City"},
        {"name": "San Fernando", "address": "Pampanga"}
      ]
    }'::jsonb
  )
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Demo auth users (email + password)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  demo_user RECORD;
BEGIN
  FOR demo_user IN
    SELECT * FROM (VALUES
      ('a1000000-0000-4000-8000-0000000000a1'::uuid, 'owner-a@demo.clinic.test'),
      ('b1000000-0000-4000-8000-0000000000b1'::uuid, 'owner-b@demo.clinic.test'),
      ('c1000000-0000-4000-8000-0000000000c1'::uuid, 'owner-c@demo.clinic.test'),
      ('d1000000-0000-4000-8000-0000000000d1'::uuid, 'sales@demo.clinic.test')
    ) AS t(id, email)
  LOOP
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', demo_user.id, 'authenticated', 'authenticated',
      demo_user.email, extensions.crypt('DemoClinic2026!', extensions.gen_salt('bf')), NOW(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, NOW(), NOW(),
      '', '', '', ''
    ) ON CONFLICT (id) DO NOTHING;

    INSERT INTO auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) VALUES (
      gen_random_uuid(), demo_user.id, demo_user.id::text,
      jsonb_build_object('sub', demo_user.id::text, 'email', demo_user.email, 'email_verified', TRUE),
      'email', NOW(), NOW(), NOW()
    ) ON CONFLICT DO NOTHING;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- Memberships
-- -----------------------------------------------------------------------------
INSERT INTO public.clinic_members (clinic_id, user_id, role) VALUES
  ('a0000000-0000-4000-8000-00000000000a', 'a1000000-0000-4000-8000-0000000000a1', 'owner'),
  ('b0000000-0000-4000-8000-00000000000b', 'b1000000-0000-4000-8000-0000000000b1', 'owner'),
  ('c0000000-0000-4000-8000-00000000000c', 'c1000000-0000-4000-8000-0000000000c1', 'owner'),
  ('a0000000-0000-4000-8000-00000000000a', 'd1000000-0000-4000-8000-0000000000d1', 'owner'),
  ('b0000000-0000-4000-8000-00000000000b', 'd1000000-0000-4000-8000-0000000000d1', 'owner'),
  ('c0000000-0000-4000-8000-00000000000c', 'd1000000-0000-4000-8000-0000000000d1', 'owner')
ON CONFLICT (clinic_id, user_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- Fictional demo patients and today's appointments (9-11 AM Manila time)
-- -----------------------------------------------------------------------------
INSERT INTO public.patients (id, clinic_id, full_name, birth_date, sex, mobile_number, senior_pwd_id) VALUES
  ('a2000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'Demo Patient Alpha', '1994-03-12', 'F', '09170000001', NULL),
  ('a2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'Demo Patient Bravo', '1989-11-02', 'F', '09170000002', NULL),
  ('b2000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000b', 'Demo Patient Charlie', '2019-06-21', 'M', '09170000003', NULL),
  ('b2000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-00000000000b', 'Demo Patient Delta', '2021-01-15', 'F', '09170000004', NULL),
  ('b2000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-00000000000b', 'Demo Patient Echo', '1955-08-30', 'M', '09170000005', 'SC-DEMO-0001'),
  ('c2000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000c', 'Demo Patient Foxtrot', '1972-04-09', 'M', '09170000006', NULL),
  ('c2000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-00000000000c', 'Demo Patient Golf', '1950-12-25', 'F', '09170000007', 'SC-DEMO-0002'),
  ('c2000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-00000000000c', 'Demo Patient Hotel', '2001-07-17', 'F', '09170000008', 'PWD-DEMO-0001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.appointments (id, clinic_id, patient_id, scheduled_at, visit_type, queue_number, status, hmo_provider, fee_php) VALUES
  ('e3000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'a2000000-0000-4000-8000-000000000001', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '9 hours', 'online_booking', 1, 'waiting',   NULL,          800.00),
  ('e3000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'a2000000-0000-4000-8000-000000000002', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '10 hours', 'walk_in',        2, 'scheduled', 'Maxicare',    800.00),
  ('e3000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-00000000000b', 'b2000000-0000-4000-8000-000000000001', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '9 hours', 'online_booking', 1, 'in_consult', 'Intellicare', 700.00),
  ('e3000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-00000000000b', 'b2000000-0000-4000-8000-000000000002', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '10 hours', 'walk_in',        2, 'waiting',   NULL,          700.00),
  ('e3000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-00000000000b', 'b2000000-0000-4000-8000-000000000003', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '11 hours', 'online_booking', 3, 'scheduled', NULL,          560.00),
  ('e3000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000001', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '9 hours', 'online_booking', 1, 'completed', 'MediCard',   1000.00),
  ('e3000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000002', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '10 hours', 'walk_in',        2, 'waiting',   NULL,          800.00),
  ('e3000000-0000-4000-8000-000000000008', 'c0000000-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000003', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '11 hours', 'online_booking', 3, 'scheduled', 'PhilCare',    800.00)
ON CONFLICT (id) DO NOTHING;
