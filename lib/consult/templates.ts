import type { SoapNote } from "./notes";

/**
 * 1-click specialty SOAP templates (Specialty SOAP Templates add-on, included
 * in Package B and C). A template fills empty sections only, so nothing the
 * doctor already typed is overwritten. Blanks are "___" for the doctor to fill.
 */

export type SoapTemplate = { id: string; label: string; soap: SoapNote };

export const SOAP_TEMPLATES: SoapTemplate[] = [
  {
    id: "general",
    label: "General Medicine",
    soap: {
      subjective: "CC: ___\nHPI: ___ day(s) history of ___. Associated: ___. Denies ___.\nPMH: ___  Meds: ___  Allergies: ___",
      objective: "BP ___/___ mmHg  HR ___  RR ___  T ___ °C  SpO2 ___%  Wt ___ kg\nGen: awake, alert, not in distress\nHEENT: ___\nChest/Lungs: ___\nCVS: ___\nAbdomen: ___",
      assessment: "___",
      plan: "Meds: ___\nAdvice: ___\nFollow-up in ___ days or earlier if symptoms worsen.",
    },
  },
  {
    id: "pediatrics",
    label: "Pediatrics",
    soap: {
      subjective: "CC: ___ (per ___ [mother/father/guardian])\nHPI: ___\nFeeding: ___  Urine/stool output: ___\nImmunizations: ___ (up to date / incomplete)\nAllergies: ___",
      objective: "Wt ___ kg (___ percentile)  Ht ___ cm  HC ___ cm\nT ___ °C  HR ___  RR ___  SpO2 ___%\nGen: active, playful / irritable; hydration: ___\nHEENT: ___\nChest/Lungs: ___\nAbdomen: ___\nSkin: ___",
      assessment: "___",
      plan: "Meds (weight-based): ___\nHome care: fluids, ___\nWarning signs explained: difficulty breathing, poor feeding, persistent fever.\nFollow-up in ___ days.",
    },
  },
  {
    id: "obgyn",
    label: "OB-GYN",
    soap: {
      subjective: "CC: ___\nLMP: ___  AOG: ___ weeks by LMP / ___ by UTZ\nG___ P___ (___-___-___-___)\nFetal movement: ___  Bleeding/discharge: ___  Contractions: ___",
      objective: "BP ___/___ mmHg  HR ___  Wt ___ kg\nFundic height: ___ cm  FHT: ___ bpm  Presentation: ___\nEdema: ___\nIE/Speculum (if done): ___",
      assessment: "Pregnancy uterine, ___ weeks AOG, ___",
      plan: "Prenatal vitamins: ___\nLabs: ___\nCounseling: danger signs of pregnancy, nutrition\nNext prenatal visit: ___",
    },
  },
  {
    id: "dermatology",
    label: "Dermatology",
    soap: {
      subjective: "CC: ___\nOnset/duration: ___  Itch: ___  Pain: ___\nTriggers: ___  Products used: ___  Previous treatment: ___",
      objective: "Distribution: ___\nPrimary lesion: ___ (macule / papule / plaque / vesicle / pustule)\nSize: ___  Color: ___  Border: ___\nSecondary changes: ___",
      assessment: "___  (DDx: ___)",
      plan: "Topical: ___\nOral: ___\nSkin care: gentle cleanser, moisturizer, sun protection\nFollow-up in ___ weeks.",
    },
  },
  {
    id: "dental",
    label: "Dental",
    soap: {
      subjective: "CC: ___\nTooth/area: ___  Pain: ___ (spontaneous / on biting / to cold)\nDuration: ___  Medical history / allergies: ___",
      objective: "Tooth #___: ___\nPercussion: ___  Palpation: ___  Mobility: ___\nGingiva: ___  Oral hygiene: ___\nRadiograph: ___",
      assessment: "___",
      plan: "Procedure done today: ___\nMeds: ___\nPost-op instructions given.\nNext appointment: ___",
    },
  },
];

/** Fills only the sections that are still empty. */
export function applyTemplate(current: SoapNote, template: SoapTemplate): SoapNote {
  const next = { ...current };
  for (const key of Object.keys(next) as (keyof SoapNote)[]) {
    if (!next[key].trim()) next[key] = template.soap[key];
  }
  return next;
}

/** Common tests for the lab request quick-pick (free for every clinic). */
export const COMMON_LAB_TESTS = [
  "CBC with platelet count",
  "Urinalysis",
  "Fecalysis",
  "Fasting blood sugar (FBS)",
  "HbA1c",
  "Lipid profile",
  "Creatinine",
  "BUN",
  "SGPT / ALT",
  "SGOT / AST",
  "Uric acid",
  "Serum sodium and potassium",
  "TSH, FT4",
  "Chest X-ray PA view",
  "ECG 12-lead",
  "Pregnancy test",
  "Dengue NS1 antigen",
  "Blood typing",
];
