-- =============================================================================
-- seed.sql — Demo tenants for the Sales Demo Bar (Package A, B, C)
-- All people, clinics and patients below are FICTIONAL demo data.
-- Demo logins (local / demo environments only — change before any shared use):
--   owner-a@demo.clinic.test, owner-b@demo.clinic.test, owner-c@demo.clinic.test
--   sales@demo.clinic.test  (owner of all three + platform admin for /admin)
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
      "about": "Santos OB-GYN Clinic is a solo practice in Quezon City focused on prenatal care, family planning and women''s wellness. Every visit is with Dra. Santos herself, so you never have to repeat your story.",
      "primaryColor": "#be185d",
      "accentColor": "#fdf2f8",
      "city": "Quezon City",
      "phone": "0917 000 1001",
      "email": "hello@santos-obgyn.demo",
      "address": "Unit 3B, Demo Medical Building, Tomas Morato Ave., Quezon City",
      "schedule": [
        {
          "day": 1,
          "open": "09:00",
          "close": "17:00"
        },
        {
          "day": 2,
          "open": "09:00",
          "close": "17:00"
        },
        {
          "day": 3,
          "open": "09:00",
          "close": "17:00"
        },
        {
          "day": 4,
          "open": "09:00",
          "close": "17:00"
        },
        {
          "day": 5,
          "open": "09:00",
          "close": "17:00"
        },
        {
          "day": 6,
          "open": "09:00",
          "close": "12:00"
        }
      ],
      "slotMinutes": 30,
      "maxDailyPerBranch": 3,
      "hmos": [
        "Maxicare",
        "Intellicare"
      ],
      "services": [
        {
          "name": "Prenatal check-ups",
          "description": "Monthly monitoring, ultrasound referrals and birth planning."
        },
        {
          "name": "Family planning",
          "description": "Counseling and options that fit your life."
        },
        {
          "name": "Pap smear & wellness",
          "description": "Annual screening and women''s health consults."
        }
      ],
      "doctors": [
        {
          "id": "maria-santos",
          "name": "Dra. Maria Santos",
          "title": "OB-GYN, FPOGS",
          "bio": "Fellow of the Philippine Obstetrical and Gynecological Society with 15 years of practice. Speaks Filipino, English and Ilocano."
        }
      ],
      "branches": [
        {
          "id": "main",
          "name": "Main Clinic",
          "address": "Tomas Morato Ave., Quezon City"
        }
      ]
    }'::jsonb
  ),
  (
    'b0000000-0000-4000-8000-00000000000b', 'demo-tier-b', NULL,
    'Bayanihan Pediatrics & Family Clinic', 'B', 5, 8, 53687091200, 9663676416, TRUE,
    '{
      "specialty": "Pediatrics & Family Medicine",
      "tagline": "Growing healthy Filipino families, one check-up at a time.",
      "about": "Bayanihan Pediatrics & Family Clinic has cared for Pasig families since 2012. Our team of pediatricians and family doctors works from two branches with shared records, so your child''s history follows them wherever you visit.",
      "primaryColor": "#0f766e",
      "accentColor": "#f0fdfa",
      "city": "Pasig City",
      "phone": "0917 000 2002",
      "email": "frontdesk@bayanihan-clinic.demo",
      "address": "Kapitolyo, Pasig City",
      "schedule": [
        {
          "day": 1,
          "open": "08:00",
          "close": "18:00"
        },
        {
          "day": 2,
          "open": "08:00",
          "close": "18:00"
        },
        {
          "day": 3,
          "open": "08:00",
          "close": "18:00"
        },
        {
          "day": 4,
          "open": "08:00",
          "close": "18:00"
        },
        {
          "day": 5,
          "open": "08:00",
          "close": "18:00"
        },
        {
          "day": 6,
          "open": "08:00",
          "close": "18:00"
        }
      ],
      "slotMinutes": 20,
      "hmos": [
        "Maxicare",
        "Intellicare",
        "MediCard",
        "PhilCare"
      ],
      "services": [
        {
          "name": "Well-baby check-ups",
          "description": "Growth monitoring and developmental milestones."
        },
        {
          "name": "Vaccinations",
          "description": "Complete DOH and optional vaccines, with a digital record."
        },
        {
          "name": "Sick visits",
          "description": "Same-day consults for fever, cough and colds."
        },
        {
          "name": "Asthma & allergy clinic",
          "description": "Pediatric pulmonology for wheezing and allergies."
        },
        {
          "name": "Family medicine",
          "description": "Check-ups and chronic care for parents and grandparents."
        },
        {
          "name": "Medical certificates",
          "description": "School, travel and employment certificates."
        }
      ],
      "gallery": [
        {
          "caption": "Kid-friendly waiting area"
        },
        {
          "caption": "Vaccination room"
        },
        {
          "caption": "Our Kapitolyo team"
        },
        {
          "caption": "Consultation room"
        },
        {
          "caption": "Ortigas branch reception"
        },
        {
          "caption": "Play corner"
        }
      ],
      "doctors": [
        {
          "id": "jose-reyes",
          "name": "Dr. Jose Reyes",
          "title": "Pediatrician, FPPS",
          "bio": "Fellow of the Philippine Pediatric Society. Special interest in newborn care and immunization.",
          "branches": [
            "kapitolyo",
            "ortigas"
          ]
        },
        {
          "id": "ana-cruz",
          "name": "Dra. Ana Cruz",
          "title": "Family Medicine",
          "bio": "Family physician for the whole household, from teens to lolos and lolas.",
          "branches": [
            "kapitolyo"
          ]
        },
        {
          "id": "paolo-lim",
          "name": "Dr. Paolo Lim",
          "title": "Pediatric Pulmonology",
          "bio": "Treats childhood asthma, chronic cough and allergies.",
          "branches": [
            "ortigas"
          ]
        }
      ],
      "branches": [
        {
          "id": "kapitolyo",
          "name": "Kapitolyo",
          "address": "Brgy. Kapitolyo, Pasig City",
          "phone": "0917 000 2002"
        },
        {
          "id": "ortigas",
          "name": "Ortigas",
          "address": "Ortigas Center, Pasig City",
          "phone": "0917 000 2003"
        }
      ]
    }'::jsonb
  ),
  (
    'c0000000-0000-4000-8000-00000000000c', 'demo-tier-c', NULL,
    'Luzon Polyclinic Group', 'C', 999, 999, 161061273600, 45097156608, TRUE,
    '{
      "specialty": "Multi-specialty Polyclinic",
      "tagline": "Specialist care across Luzon, all under one patient record.",
      "about": "Luzon Polyclinic Group brings internal medicine, dermatology, orthopedics and dentistry together in three branches. One patient record follows you to every branch, and every specialist sees the same history.",
      "primaryColor": "#1d4ed8",
      "accentColor": "#eff6ff",
      "city": "Metro Manila & Central Luzon",
      "phone": "(02) 8000 3003",
      "email": "care@luzonpoly.demo",
      "address": "Makati City",
      "schedule": [
        {
          "day": 0,
          "open": "07:00",
          "close": "21:00"
        },
        {
          "day": 1,
          "open": "07:00",
          "close": "21:00"
        },
        {
          "day": 2,
          "open": "07:00",
          "close": "21:00"
        },
        {
          "day": 3,
          "open": "07:00",
          "close": "21:00"
        },
        {
          "day": 4,
          "open": "07:00",
          "close": "21:00"
        },
        {
          "day": 5,
          "open": "07:00",
          "close": "21:00"
        },
        {
          "day": 6,
          "open": "07:00",
          "close": "21:00"
        }
      ],
      "slotMinutes": 30,
      "hmos": [
        "Maxicare",
        "Intellicare",
        "MediCard",
        "PhilCare",
        "Cocolife",
        "ValuCare"
      ],
      "services": [
        {
          "name": "Internal medicine",
          "description": "Diabetes, hypertension and annual physical exams."
        },
        {
          "name": "Dermatology",
          "description": "Acne, skin allergies and skin checks."
        },
        {
          "name": "Orthopedics",
          "description": "Joint pain, sports injuries and fracture follow-ups."
        },
        {
          "name": "Dentistry",
          "description": "Cleaning, fillings, extractions and braces consults."
        },
        {
          "name": "Laboratory",
          "description": "Blood tests and urinalysis with results on file."
        },
        {
          "name": "Executive check-ups",
          "description": "Half-day packages for companies and HMOs."
        }
      ],
      "gallery": [
        {
          "caption": "Makati lobby"
        },
        {
          "caption": "Dental suite"
        },
        {
          "caption": "Alabang consultation wing"
        },
        {
          "caption": "In-house laboratory"
        },
        {
          "caption": "San Fernando branch"
        },
        {
          "caption": "Orthopedic rehab area"
        },
        {
          "caption": "Pharmacy counter"
        },
        {
          "caption": "Our specialists"
        }
      ],
      "doctors": [
        {
          "id": "ramon-garcia",
          "name": "Dr. Ramon Garcia",
          "title": "Internal Medicine",
          "bio": "Diplomate in internal medicine. Manages diabetes and heart-risk patients.",
          "branches": [
            "makati",
            "alabang"
          ]
        },
        {
          "id": "liza-mendoza",
          "name": "Dra. Liza Mendoza",
          "title": "Dermatology",
          "bio": "Board-certified dermatologist for medical and cosmetic skin care.",
          "branches": [
            "makati"
          ]
        },
        {
          "id": "carlo-bautista",
          "name": "Dr. Carlo Bautista",
          "title": "Orthopedics",
          "bio": "Orthopedic surgeon focused on sports injuries and joint care.",
          "branches": [
            "alabang",
            "san-fernando"
          ]
        },
        {
          "id": "grace-tan",
          "name": "Dra. Grace Tan",
          "title": "Dentistry",
          "bio": "General and family dentist. Gentle with first-time and nervous patients.",
          "branches": [
            "makati",
            "alabang",
            "san-fernando"
          ]
        }
      ],
      "branches": [
        {
          "id": "makati",
          "name": "Makati",
          "address": "Ayala Ave., Makati City",
          "phone": "(02) 8000 3003",
          "schedule": [
            {
              "day": 0,
              "open": "07:00",
              "close": "21:00"
            },
            {
              "day": 1,
              "open": "07:00",
              "close": "21:00"
            },
            {
              "day": 2,
              "open": "07:00",
              "close": "21:00"
            },
            {
              "day": 3,
              "open": "07:00",
              "close": "21:00"
            },
            {
              "day": 4,
              "open": "07:00",
              "close": "21:00"
            },
            {
              "day": 5,
              "open": "07:00",
              "close": "21:00"
            },
            {
              "day": 6,
              "open": "07:00",
              "close": "21:00"
            }
          ]
        },
        {
          "id": "alabang",
          "name": "Alabang",
          "address": "Filinvest City, Alabang, Muntinlupa City",
          "phone": "(02) 8000 3004",
          "schedule": [
            {
              "day": 1,
              "open": "08:00",
              "close": "20:00"
            },
            {
              "day": 2,
              "open": "08:00",
              "close": "20:00"
            },
            {
              "day": 3,
              "open": "08:00",
              "close": "20:00"
            },
            {
              "day": 4,
              "open": "08:00",
              "close": "20:00"
            },
            {
              "day": 5,
              "open": "08:00",
              "close": "20:00"
            },
            {
              "day": 6,
              "open": "08:00",
              "close": "20:00"
            }
          ]
        },
        {
          "id": "san-fernando",
          "name": "San Fernando",
          "address": "Jose Abad Santos Ave., San Fernando, Pampanga",
          "phone": "(045) 000 3005",
          "schedule": [
            {
              "day": 1,
              "open": "08:00",
              "close": "17:00"
            },
            {
              "day": 2,
              "open": "08:00",
              "close": "17:00"
            },
            {
              "day": 3,
              "open": "08:00",
              "close": "17:00"
            },
            {
              "day": 4,
              "open": "08:00",
              "close": "17:00"
            },
            {
              "day": 5,
              "open": "08:00",
              "close": "17:00"
            },
            {
              "day": 6,
              "open": "08:00",
              "close": "17:00"
            }
          ]
        }
      ]
    }'::jsonb
  )
ON CONFLICT (id) DO UPDATE SET theme_config = EXCLUDED.theme_config;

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

-- Platform admin (agency owner) for the /admin panel. 005_admin_settings.sql.
INSERT INTO public.platform_admins (user_id) VALUES
  ('d1000000-0000-4000-8000-0000000000d1')
ON CONFLICT (user_id) DO NOTHING;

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

INSERT INTO public.appointments (id, clinic_id, patient_id, scheduled_at, visit_type, queue_number, status, hmo_provider, fee_php, requested_doctor, branch_name) VALUES
  ('e3000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'a2000000-0000-4000-8000-000000000001', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '9 hours', 'online_booking', 1, 'waiting',   NULL,          800.00, 'Dra. Maria Santos', 'Main Clinic'),
  ('e3000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'a2000000-0000-4000-8000-000000000002', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '10 hours', 'walk_in',        NULL, 'scheduled', 'Maxicare',    800.00, 'Dra. Maria Santos', 'Main Clinic'),
  ('e3000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-00000000000b', 'b2000000-0000-4000-8000-000000000001', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '9 hours', 'online_booking', 1, 'in_consult', 'Intellicare', 700.00, 'Dr. Jose Reyes', 'Kapitolyo'),
  ('e3000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-00000000000b', 'b2000000-0000-4000-8000-000000000002', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '10 hours', 'walk_in',        2, 'waiting',   NULL,          700.00, 'Dra. Ana Cruz', 'Kapitolyo'),
  ('e3000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-00000000000b', 'b2000000-0000-4000-8000-000000000003', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '11 hours', 'online_booking', NULL, 'scheduled', NULL,          560.00, 'Dr. Jose Reyes', 'Kapitolyo'),
  ('e3000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000001', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '9 hours', 'online_booking', 1, 'completed', 'MediCard',   1000.00, NULL, NULL),
  ('e3000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000002', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '10 hours', 'walk_in',        2, 'waiting',   NULL,          800.00, NULL, NULL),
  ('e3000000-0000-4000-8000-000000000008', 'c0000000-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000003', (date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila') + INTERVAL '11 hours', 'online_booking', NULL, 'scheduled', 'PhilCare',    800.00, NULL, NULL)
ON CONFLICT (id) DO NOTHING;

-- Queue numbers belong to a Manila day (003_queue_and_records.sql).
UPDATE public.appointments
SET queue_date = (scheduled_at AT TIME ZONE 'Asia/Manila')::date,
    checked_in_at = coalesce(checked_in_at, scheduled_at),
    consult_started_at = CASE WHEN status IN ('in_consult', 'completed') THEN coalesce(consult_started_at, scheduled_at + INTERVAL '10 minutes') END,
    completed_at = CASE WHEN status = 'completed' THEN coalesce(completed_at, scheduled_at + INTERVAL '30 minutes') END
WHERE id::text LIKE 'e3000000-%' AND queue_number IS NOT NULL AND queue_date IS NULL;

-- 006: SMS confirmation add-on on the Package C demo only (email is free for all).
UPDATE public.clinics SET sms_addon_enabled = (slug = 'demo-tier-c')
WHERE slug IN ('demo-tier-a', 'demo-tier-b', 'demo-tier-c');

-- 019: prepaid SMS credits. The Package C demo starts with 500 (once).
WITH c AS (
  UPDATE public.clinics SET sms_credits_balance = sms_credits_balance + 500
  WHERE slug = 'demo-tier-c' AND NOT EXISTS (
    SELECT 1 FROM public.sms_credit_ledger l WHERE l.clinic_id = clinics.id AND l.reason = 'starting_balance'
  )
  RETURNING id, sms_credits_balance
)
INSERT INTO public.sms_credit_ledger (clinic_id, delta, balance_after, reason, note)
SELECT id, 500, sms_credits_balance, 'starting_balance', 'Demo starting balance' FROM c;


-- 009: Add-ons are paid on top of every package. The Package C demo shows them all.
UPDATE public.clinics SET reports_addon_enabled = (slug = 'demo-tier-c'), billing_addon_enabled = (slug = 'demo-tier-c')
WHERE slug IN ('demo-tier-a', 'demo-tier-b', 'demo-tier-c');

-- 027: Growth includes 1 branch. The Growth demo clinic has two, so it pays
-- for one Extra Branch add-on (the usual way a Growth clinic adds a branch).
INSERT INTO public.clinic_addons (clinic_id, code, quantity, monthly_price_php)
SELECT c.id, 'addon_extra_branch', 1, u.price_php
FROM public.clinics c JOIN public.upgrade_catalog u ON u.code = 'addon_extra_branch'
WHERE c.slug = 'demo-tier-b'
ON CONFLICT (clinic_id, code) DO NOTHING;
UPDATE public.clinics SET max_branches = greatest(max_branches, 2) WHERE slug = 'demo-tier-b';
