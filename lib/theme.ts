import type { Json } from "@/types/database";

/** Typed view of clinics.theme_config with safe defaults. */
export type ClinicTheme = {
  specialty: string | null;
  tagline: string | null;
  primaryColor: string;
  accentColor: string;
  city: string | null;
  hours: { days: string; time: string }[];
  hmos: string[];
  doctors: { name: string; title: string }[];
  branches: { name: string; address: string }[];
};

const HEX_COLOR = /^#[0-9a-f]{3,8}$/i;

function asRecord(value: Json | undefined): Record<string, Json | undefined> {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function asString(value: Json | undefined): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function asColor(value: Json | undefined, fallback: string): string {
  const color = asString(value);
  return color && HEX_COLOR.test(color) ? color : fallback;
}

function asList<T>(value: Json | undefined, map: (item: Record<string, Json | undefined>) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => map(asRecord(item))).filter((item): item is T => item !== null);
}

export function parseThemeConfig(raw: Json): ClinicTheme {
  const theme = asRecord(raw);
  const hmos = Array.isArray(theme.hmos)
    ? theme.hmos.filter((hmo): hmo is string => typeof hmo === "string")
    : [];

  return {
    specialty: asString(theme.specialty),
    tagline: asString(theme.tagline),
    primaryColor: asColor(theme.primaryColor, "#0f172a"),
    accentColor: asColor(theme.accentColor, "#f8fafc"),
    city: asString(theme.city),
    hours: asList(theme.hours, (row) => {
      const days = asString(row.days);
      const time = asString(row.time);
      return days && time ? { days, time } : null;
    }),
    hmos,
    doctors: asList(theme.doctors, (row) => {
      const name = asString(row.name);
      return name ? { name, title: asString(row.title) ?? "" } : null;
    }),
    branches: asList(theme.branches, (row) => {
      const name = asString(row.name);
      return name ? { name, address: asString(row.address) ?? "" } : null;
    }),
  };
}
