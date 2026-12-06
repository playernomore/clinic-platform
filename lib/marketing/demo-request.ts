import "server-only";

import { BRAND } from "@/lib/brand";
import { PLANS } from "@/lib/plans";
import type { PlanTier } from "@/types/database";

import { SPECIALTIES } from "./constants";


export type DemoRequest = {
  name: string;
  clinic: string;
  specialty: string;
  city: string;
  mobile: string;
  email: string;
  pkg: PlanTier | "unsure";
  doctors: string;
  branches: string;
  message: string;
};

export type DemoRequestField = keyof DemoRequest;
export type DemoRequestErrors = Partial<Record<DemoRequestField, string>>;

const MOBILE_RE = /^(?:\+?63|0)9\d{9}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function text(formData: FormData, name: string, max: number): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

/** Reads and checks the form. Returns the cleaned request or field errors. */
export function parseDemoRequest(
  formData: FormData,
): { ok: true; value: DemoRequest } | { ok: false; errors: DemoRequestErrors } {
  const rawMessage = formData.get("message");
  const pkgInput = text(formData, "pkg", 10);
  const value: DemoRequest = {
    name: text(formData, "name", 100),
    clinic: text(formData, "clinic", 120),
    specialty: text(formData, "specialty", 40),
    city: text(formData, "city", 80),
    mobile: text(formData, "mobile", 20).replace(/[\s-]/g, ""),
    email: text(formData, "email", 160).toLowerCase(),
    pkg: pkgInput === "A" || pkgInput === "B" || pkgInput === "C" ? pkgInput : "unsure",
    doctors: text(formData, "doctors", 3),
    branches: text(formData, "branches", 3),
    message: typeof rawMessage === "string" ? rawMessage.trim().slice(0, 1000) : "",
  };

  const errors: DemoRequestErrors = {};
  if (value.name.length < 2) errors.name = "Please enter your name.";
  if (value.clinic.length < 2) errors.clinic = "Please enter your clinic's name.";
  if (!(SPECIALTIES as readonly string[]).includes(value.specialty)) errors.specialty = "Please pick a specialty.";
  if (value.city.length < 2) errors.city = "Please enter your city or municipality.";
  if (!MOBILE_RE.test(value.mobile)) errors.mobile = "Enter a mobile number like 0917 123 4567.";
  if (value.email && !EMAIL_RE.test(value.email)) errors.email = "Enter a valid email, or leave it blank.";
  if (value.doctors && !/^\d{1,3}$/.test(value.doctors)) errors.doctors = "Enter a number of doctors.";
  if (value.branches && !/^\d{1,3}$/.test(value.branches)) errors.branches = "Enter a number of branches.";

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** The lead email sent to the sales inbox. */
export function demoRequestEmail(request: DemoRequest): { subject: string; text: string; html: string } {
  const pkg = request.pkg === "unsure" ? "Not sure yet" : `Package ${request.pkg} (${PLANS[request.pkg].name})`;
  const rows: [string, string][] = [
    ["Name", request.name],
    ["Clinic", request.clinic],
    ["Specialty", request.specialty],
    ["City", request.city],
    ["Mobile", request.mobile],
    ["Email", request.email || "(not given)"],
    ...(request.pkg === "unsure" ? [] : ([["Package", pkg]] as [string, string][])),
    ["Doctors", request.doctors || "(not given)"],
    ["Branches", request.branches || "(not given)"],
    ["Message", request.message || "(none)"],
  ];
  return {
    subject: `${BRAND.product} demo request: ${request.clinic} (${request.city})`,
    text: rows.map(([k, v]) => `${k}: ${v}`).join("\n"),
    html: `<h2>New ${escapeHtml(BRAND.product)} demo request</h2><table cellpadding="4">${rows
      .map(([k, v]) => `<tr><th align="left">${escapeHtml(k)}</th><td>${escapeHtml(v).replace(/\n/g, "<br>")}</td></tr>`)
      .join("")}</table>`,
  };
}
