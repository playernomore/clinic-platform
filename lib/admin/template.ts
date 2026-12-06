import type { Json, PlanTier } from "@/types/database";

/** A starter website for a newly created clinic; the owner fills in the rest in Settings > Website. */
export function starterTheme(input: { tier: PlanTier; specialty: string | null; city: string | null }): Json {
  const weekdays = [1, 2, 3, 4, 5].map((day) => ({ day, open: "09:00", close: "17:00" }));
  return {
    specialty: input.specialty,
    tagline: "Book your appointment online in under a minute.",
    about: null,
    primaryColor: input.tier === "A" ? "#be185d" : input.tier === "B" ? "#0f766e" : "#1d4ed8",
    accentColor: input.tier === "A" ? "#fdf2f8" : input.tier === "B" ? "#f0fdfa" : "#eff6ff",
    city: input.city,
    schedule: [...weekdays, { day: 6, open: "09:00", close: "12:00" }],
    slotMinutes: 30,
    hmos: [],
    services: [],
    gallery: [],
    doctors: [],
    branches: [{ id: "main", name: "Main Clinic", address: input.city ?? "" }],
  };
}
