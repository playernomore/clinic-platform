import { checkNewPassword } from "@/lib/auth/password";
import { parseEmail, parseSlug } from "@/lib/admin/validate";
import { SPECIALTIES } from "@/lib/marketing/constants";
import type { PlanTier } from "@/types/database";

/** The free-trial sign-up form (/signup), checked on the server. */
export type TrialSignup = {
  tier: PlanTier;
  clinic: string;
  slug: string;
  specialty: string;
  city: string;
  name: string;
  email: string;
  /** Normalised to 09xxxxxxxxx. */
  mobile: string;
  password: string;
};

export type TrialSignupField = keyof TrialSignup | "agree";
export type TrialSignupErrors = Partial<Record<TrialSignupField, string>>;

const MOBILE_RE = /^(?:\+?63|0)9\d{9}$/;

function text(formData: FormData, name: string, max: number): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

/** A web address suggestion from the clinic name, e.g. "Santos OB-GYN Clinic" → "santos-ob-gyn-clinic". */
export function suggestSlug(clinicName: string): string {
  return clinicName
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

export function parseTrialSignup(
  formData: FormData,
): { ok: true; value: TrialSignup } | { ok: false; errors: TrialSignupErrors } {
  const tierInput = text(formData, "tier", 2);
  const rawPassword = formData.get("password");
  const password = typeof rawPassword === "string" ? rawPassword : "";
  const errors: TrialSignupErrors = {};

  const tier = tierInput === "A" || tierInput === "B" || tierInput === "C" ? tierInput : null;
  if (!tier) errors.tier = "Pick a package to try.";

  const clinic = text(formData, "clinic", 120);
  if (clinic.length < 2) errors.clinic = "Please enter your clinic's name.";

  const slugResult = parseSlug(text(formData, "slug", 63));
  if (!slugResult.ok) errors.slug = slugResult.error;
  else if (slugResult.value.startsWith("demo-") || slugResult.value.length < 3) {
    errors.slug = "Pick a web address with at least 3 characters.";
  }

  const specialty = text(formData, "specialty", 40);
  if (!(SPECIALTIES as readonly string[]).includes(specialty)) errors.specialty = "Please pick a specialty.";

  const city = text(formData, "city", 80);
  if (city.length < 2) errors.city = "Please enter your city or municipality.";

  const name = text(formData, "name", 100);
  if (name.length < 2) errors.name = "Please enter your name.";

  const emailResult = parseEmail(text(formData, "email", 160));
  if (!emailResult.ok) errors.email = emailResult.error;
  else if (emailResult.value.endsWith("@demo.clinic.test")) errors.email = "Use your own email address.";

  const mobileRaw = text(formData, "mobile", 20).replace(/[\s-]/g, "");
  if (!MOBILE_RE.test(mobileRaw)) errors.mobile = "Enter a mobile number like 0917 123 4567.";

  const passwordError = checkNewPassword(password, password);
  if (passwordError) errors.password = passwordError;

  if (formData.get("agree") !== "on") errors.agree = "Please agree to continue.";

  if (Object.keys(errors).length || !tier || !slugResult.ok || !emailResult.ok) return { ok: false, errors };
  return {
    ok: true,
    value: {
      tier,
      clinic,
      slug: slugResult.value,
      specialty,
      city,
      name,
      email: emailResult.value,
      mobile: mobileRaw.replace(/^\+?63/, "0"),
      password,
    },
  };
}
