import type { Json, PublicClinic } from "@/types/database";

/**
 * Built-in copy of the three demo tenants from supabase/seed.sql.
 * Used as a fallback when Supabase is not configured, so the public demo
 * sites and the Sales Demo Bar still work in a fresh checkout or preview.
 * All data is fictional. Keep in sync with seed.sql (theme_config is
 * copied there verbatim).
 */

const weekdays = (from: number, to: number, open: string, close: string) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ day: (from + i) % 7, open, close }));

export const DEMO_THEMES: Record<"A" | "B" | "C", Json> = {
  A: {
    specialty: "Obstetrics & Gynecology",
    tagline: "Gentle, personal care for every stage of motherhood.",
    about:
      "Santos OB-GYN Clinic is a solo practice in Quezon City focused on prenatal care, family planning and women's wellness. Every visit is with Dra. Santos herself, so you never have to repeat your story.",
    primaryColor: "#be185d",
    accentColor: "#fdf2f8",
    city: "Quezon City",
    phone: "0917 000 1001",
    email: "hello@santos-obgyn.demo",
    address: "Unit 3B, Demo Medical Building, Tomas Morato Ave., Quezon City",
    schedule: [...weekdays(1, 5, "09:00", "17:00"), { day: 6, open: "09:00", close: "12:00" }],
    slotMinutes: 30,
    // 010: a small daily cap so the sales demo shows "Fully booked" days.
    maxDailyPerBranch: 3,
    hmos: ["Maxicare", "Intellicare"],
    services: [
      { name: "Prenatal check-ups", description: "Monthly monitoring, ultrasound referrals and birth planning." },
      { name: "Family planning", description: "Counseling and options that fit your life." },
      { name: "Pap smear & wellness", description: "Annual screening and women's health consults." },
    ],
    doctors: [
      {
        id: "maria-santos",
        name: "Dra. Maria Santos",
        title: "OB-GYN, FPOGS",
        bio: "Fellow of the Philippine Obstetrical and Gynecological Society with 15 years of practice. Speaks Filipino, English and Ilocano.",
      },
    ],
    branches: [{ id: "main", name: "Main Clinic", address: "Tomas Morato Ave., Quezon City" }],
  },
  B: {
    specialty: "Pediatrics & Family Medicine",
    tagline: "Growing healthy Filipino families, one check-up at a time.",
    about:
      "Bayanihan Pediatrics & Family Clinic has cared for Pasig families since 2012. Our team of pediatricians and family doctors works from two branches with shared records, so your child's history follows them wherever you visit.",
    primaryColor: "#0f766e",
    accentColor: "#f0fdfa",
    city: "Pasig City",
    phone: "0917 000 2002",
    email: "frontdesk@bayanihan-clinic.demo",
    address: "Kapitolyo, Pasig City",
    schedule: weekdays(1, 6, "08:00", "18:00"),
    slotMinutes: 20,
    hmos: ["Maxicare", "Intellicare", "MediCard", "PhilCare"],
    services: [
      { name: "Well-baby check-ups", description: "Growth monitoring and developmental milestones." },
      { name: "Vaccinations", description: "Complete DOH and optional vaccines, with a digital record." },
      { name: "Sick visits", description: "Same-day consults for fever, cough and colds." },
      { name: "Asthma & allergy clinic", description: "Pediatric pulmonology for wheezing and allergies." },
      { name: "Family medicine", description: "Check-ups and chronic care for parents and grandparents." },
      { name: "Medical certificates", description: "School, travel and employment certificates." },
    ],
    gallery: [
      { caption: "Kid-friendly waiting area" },
      { caption: "Vaccination room" },
      { caption: "Our Kapitolyo team" },
      { caption: "Consultation room" },
      { caption: "Ortigas branch reception" },
      { caption: "Play corner" },
    ],
    doctors: [
      {
        id: "jose-reyes",
        name: "Dr. Jose Reyes",
        title: "Pediatrician, FPPS",
        bio: "Fellow of the Philippine Pediatric Society. Special interest in newborn care and immunization.",
        branches: ["kapitolyo", "ortigas"],
      },
      {
        id: "ana-cruz",
        name: "Dra. Ana Cruz",
        title: "Family Medicine",
        bio: "Family physician for the whole household, from teens to lolos and lolas.",
        branches: ["kapitolyo"],
      },
      {
        id: "paolo-lim",
        name: "Dr. Paolo Lim",
        title: "Pediatric Pulmonology",
        bio: "Treats childhood asthma, chronic cough and allergies.",
        branches: ["ortigas"],
      },
    ],
    branches: [
      { id: "kapitolyo", name: "Kapitolyo", address: "Brgy. Kapitolyo, Pasig City", phone: "0917 000 2002" },
      { id: "ortigas", name: "Ortigas", address: "Ortigas Center, Pasig City", phone: "0917 000 2003" },
    ],
  },
  C: {
    specialty: "Multi-specialty Polyclinic",
    tagline: "Specialist care across Luzon, all under one patient record.",
    about:
      "Luzon Polyclinic Group brings internal medicine, dermatology, orthopedics and dentistry together in three branches. One patient record follows you to every branch, and every specialist sees the same history.",
    primaryColor: "#1d4ed8",
    accentColor: "#eff6ff",
    city: "Metro Manila & Central Luzon",
    phone: "(02) 8000 3003",
    email: "care@luzonpoly.demo",
    address: "Makati City",
    schedule: weekdays(0, 6, "07:00", "21:00"),
    slotMinutes: 30,
    hmos: ["Maxicare", "Intellicare", "MediCard", "PhilCare", "Cocolife", "ValuCare"],
    services: [
      { name: "Internal medicine", description: "Diabetes, hypertension and annual physical exams." },
      { name: "Dermatology", description: "Acne, skin allergies and skin checks." },
      { name: "Orthopedics", description: "Joint pain, sports injuries and fracture follow-ups." },
      { name: "Dentistry", description: "Cleaning, fillings, extractions and braces consults." },
      { name: "Laboratory", description: "Blood tests and urinalysis with results on file." },
      { name: "Executive check-ups", description: "Half-day packages for companies and HMOs." },
    ],
    gallery: [
      { caption: "Makati lobby" },
      { caption: "Dental suite" },
      { caption: "Alabang consultation wing" },
      { caption: "In-house laboratory" },
      { caption: "San Fernando branch" },
      { caption: "Orthopedic rehab area" },
      { caption: "Pharmacy counter" },
      { caption: "Our specialists" },
    ],
    doctors: [
      {
        id: "ramon-garcia",
        name: "Dr. Ramon Garcia",
        title: "Internal Medicine",
        bio: "Diplomate in internal medicine. Manages diabetes and heart-risk patients.",
        branches: ["makati", "alabang"],
      },
      {
        id: "liza-mendoza",
        name: "Dra. Liza Mendoza",
        title: "Dermatology",
        bio: "Board-certified dermatologist for medical and cosmetic skin care.",
        branches: ["makati"],
      },
      {
        id: "carlo-bautista",
        name: "Dr. Carlo Bautista",
        title: "Orthopedics",
        bio: "Orthopedic surgeon focused on sports injuries and joint care.",
        branches: ["alabang", "san-fernando"],
      },
      {
        id: "grace-tan",
        name: "Dra. Grace Tan",
        title: "Dentistry",
        bio: "General and family dentist. Gentle with first-time and nervous patients.",
        branches: ["makati", "alabang", "san-fernando"],
      },
    ],
    branches: [
      {
        id: "makati",
        name: "Makati",
        address: "Ayala Ave., Makati City",
        phone: "(02) 8000 3003",
        schedule: weekdays(0, 6, "07:00", "21:00"),
      },
      {
        id: "alabang",
        name: "Alabang",
        address: "Filinvest City, Alabang, Muntinlupa City",
        phone: "(02) 8000 3004",
        schedule: weekdays(1, 6, "08:00", "20:00"),
      },
      {
        id: "san-fernando",
        name: "San Fernando",
        address: "Jose Abad Santos Ave., San Fernando, Pampanga",
        phone: "(045) 000 3005",
        schedule: weekdays(1, 6, "08:00", "17:00"),
      },
    ],
  },
};

export const DEMO_TENANTS: PublicClinic[] = [
  {
    id: "a0000000-0000-4000-8000-00000000000a",
    slug: "demo-tier-a",
    custom_domain: null,
    name: "Santos OB-GYN Clinic",
    plan_tier: "A",
    max_doctors: 1,
    max_staff: 2,
    storage_quota_bytes: 16106127360,
    drive_sync_enabled: false,
    theme_config: DEMO_THEMES.A,
    status: "active",
    trial_ends_at: null,
  },
  {
    id: "b0000000-0000-4000-8000-00000000000b",
    slug: "demo-tier-b",
    custom_domain: null,
    name: "Bayanihan Pediatrics & Family Clinic",
    plan_tier: "B",
    max_doctors: 5,
    max_staff: 8,
    storage_quota_bytes: 53687091200,
    drive_sync_enabled: true,
    theme_config: DEMO_THEMES.B,
    status: "active",
    trial_ends_at: null,
  },
  {
    id: "c0000000-0000-4000-8000-00000000000c",
    slug: "demo-tier-c",
    custom_domain: null,
    name: "Luzon Polyclinic Group",
    plan_tier: "C",
    max_doctors: 999,
    max_staff: 999,
    storage_quota_bytes: 161061273600,
    drive_sync_enabled: true,
    theme_config: DEMO_THEMES.C,
    status: "active",
    trial_ends_at: null,
  },
];
