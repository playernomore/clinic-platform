import type { PublicClinic } from "@/types/database";

/**
 * Built-in copy of the three demo tenants from supabase/seed.sql.
 * Used as a fallback when Supabase is not configured, so the public demo
 * sites and the Sales Demo Bar still work in a fresh checkout or preview.
 * All data is fictional.
 */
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
    theme_config: {
      specialty: "Obstetrics & Gynecology",
      tagline: "Gentle, personal care for every stage of motherhood.",
      primaryColor: "#be185d",
      accentColor: "#fdf2f8",
      city: "Quezon City",
      hours: [
        { days: "Mon–Fri", time: "9:00 AM – 5:00 PM" },
        { days: "Sat", time: "9:00 AM – 12:00 NN" },
      ],
      hmos: ["Maxicare", "Intellicare"],
      doctors: [{ name: "Dra. Maria Santos", title: "OB-GYN, FPOGS" }],
      branches: [{ name: "Main Clinic", address: "Quezon City" }],
    },
  },
  {
    id: "b0000000-0000-4000-8000-00000000000b",
    slug: "demo-tier-b",
    custom_domain: null,
    name: "Bayanihan Pediatrics & Family Clinic",
    plan_tier: "B",
    max_doctors: 5,
    max_staff: 5,
    storage_quota_bytes: 53687091200,
    drive_sync_enabled: true,
    theme_config: {
      specialty: "Pediatrics & Family Medicine",
      tagline: "Growing healthy Filipino families, one check-up at a time.",
      primaryColor: "#0f766e",
      accentColor: "#f0fdfa",
      city: "Pasig City",
      hours: [{ days: "Mon–Sat", time: "8:00 AM – 6:00 PM" }],
      hmos: ["Maxicare", "Intellicare", "MediCard", "PhilCare"],
      doctors: [
        { name: "Dr. Jose Reyes", title: "Pediatrician, FPPS" },
        { name: "Dra. Ana Cruz", title: "Family Medicine" },
        { name: "Dr. Paolo Lim", title: "Pediatric Pulmonology" },
      ],
      branches: [
        { name: "Kapitolyo", address: "Pasig City" },
        { name: "Ortigas", address: "Pasig City" },
      ],
    },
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
    theme_config: {
      specialty: "Multi-specialty Polyclinic",
      tagline: "Specialist care across Luzon, all under one patient record.",
      primaryColor: "#1d4ed8",
      accentColor: "#eff6ff",
      city: "Metro Manila & Central Luzon",
      hours: [{ days: "Mon–Sun", time: "7:00 AM – 9:00 PM" }],
      hmos: ["Maxicare", "Intellicare", "MediCard", "PhilCare", "Cocolife", "ValuCare"],
      doctors: [
        { name: "Dr. Ramon Garcia", title: "Internal Medicine" },
        { name: "Dra. Liza Mendoza", title: "Dermatology" },
        { name: "Dr. Carlo Bautista", title: "Orthopedics" },
        { name: "Dra. Grace Tan", title: "Dentistry" },
      ],
      branches: [
        { name: "Makati", address: "Makati City" },
        { name: "Alabang", address: "Muntinlupa City" },
        { name: "San Fernando", address: "Pampanga" },
      ],
    },
  },
];
