/**
 * CSV import for Done-For-You encoding (020). Pure functions shared by the
 * admin page (file check before upload), the demo store and tests. The
 * database checks every row again (admin_import_patients /
 * admin_import_medicines); these rules mirror it.
 */

export type ImportKind = "patients" | "medicines";

export const IMPORT_LIMITS: Record<ImportKind, number> = { patients: 2000, medicines: 500 };

/** Columns in the template, then accepted header spellings. */
export const IMPORT_COLUMNS: Record<ImportKind, { key: string; label: string; aliases: string[]; required?: boolean }[]> = {
  patients: [
    { key: "full_name", label: "full_name", aliases: ["name", "patient", "patient name", "full name"], required: true },
    { key: "mobile", label: "mobile", aliases: ["mobile number", "mobile_number", "cellphone", "phone", "contact"] },
    { key: "birth_date", label: "birth_date", aliases: ["birthdate", "birthday", "date of birth", "dob"] },
    { key: "sex", label: "sex", aliases: ["gender"] },
    { key: "senior_pwd_id", label: "senior_pwd_id", aliases: ["senior id", "pwd id", "osca id", "senior/pwd id"] },
    { key: "notes", label: "notes", aliases: ["remarks", "allergies"] },
  ],
  medicines: [
    { key: "medicine_name", label: "medicine_name", aliases: ["medicine", "brand", "name", "item"], required: true },
    { key: "generic_name", label: "generic_name", aliases: ["generic"] },
    { key: "lot_number", label: "lot_number", aliases: ["lot", "lot no", "batch"] },
    { key: "expiry_date", label: "expiry_date", aliases: ["expiry", "exp", "expiration"], required: true },
    { key: "boxes", label: "boxes", aliases: ["qty", "quantity", "boxes in stock"], required: true },
    { key: "tablets_per_box", label: "tablets_per_box", aliases: ["per box", "pcs per box", "tablets"], required: true },
    { key: "price_per_tablet", label: "price_per_tablet", aliases: ["price", "srp", "unit price"], required: true },
    { key: "senior_pwd_eligible", label: "senior_pwd_eligible", aliases: ["senior/pwd", "discount eligible", "vat exempt"] },
  ],
};

export const IMPORT_TEMPLATES: Record<ImportKind, string> = {
  patients:
    "full_name,mobile,birth_date,sex,senior_pwd_id,notes\n" +
    "Juan Dela Cruz,09171234567,1958-03-14,M,SC-12345,Hypertension\n" +
    "Maria Santos,0918 765 4321,1990-11-02,F,,\n",
  medicines:
    "medicine_name,generic_name,lot_number,expiry_date,boxes,tablets_per_box,price_per_tablet,senior_pwd_eligible\n" +
    "Biogesic 500mg,Paracetamol,BG2401,2027-06-30,10,100,2.50,yes\n" +
    "Ceelin Plus,Ascorbic Acid + Zinc,CP118,2027-01-31,4,30,6.00,no\n",
};

export const IMPORT_ERROR_LABEL: Record<string, string> = {
  name: "Name is missing or too short",
  mobile: "Mobile is not a PH mobile number (09XXXXXXXXX)",
  birth_date: "Birth date must be YYYY-MM-DD and not in the future",
  sex: "Sex must be M or F",
  too_long: "A value is too long",
  format: "A number or date is not readable",
  expiry: "Expiry must be YYYY-MM-DD and after today",
  quantity: "Boxes and tablets per box must be 1 to 10,000",
  price: "Price per tablet must be a number with up to 2 decimals",
  eligible: "Senior/PWD eligible must be yes or no",
};

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

const norm = (value: string) => value.trim().toLowerCase().replace(/[_\s]+/g, " ");

export type MappedCsv =
  | { ok: true; rows: Record<string, string>[]; ignored: string[] }
  | { ok: false; error: string };

/** Header row to template keys; values trimmed. */
export function mapCsv(kind: ImportKind, text: string): MappedCsv {
  const [header, ...body] = parseCsv(text);
  if (!header) return { ok: false, error: "The file is empty." };
  const columns = IMPORT_COLUMNS[kind];
  const keys = header.map((cell) => {
    const h = norm(cell);
    return columns.find((col) => norm(col.key) === h || col.aliases.some((alias) => norm(alias) === h))?.key ?? null;
  });
  const missing = columns.filter((col) => col.required && !keys.includes(col.key)).map((col) => col.label);
  if (missing.length) return { ok: false, error: `Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Use the template.` };
  if (!body.length) return { ok: false, error: "The file has a header but no rows." };
  if (body.length > IMPORT_LIMITS[kind]) {
    return { ok: false, error: `Up to ${IMPORT_LIMITS[kind].toLocaleString("en-PH")} rows per file. Split the file and import each part.` };
  }
  const rows = body.map((cells) => {
    const out: Record<string, string> = {};
    keys.forEach((key, i) => {
      if (key) out[key] = (cells[i] ?? "").trim();
    });
    return out;
  });
  return { ok: true, rows, ignored: header.filter((_, i) => !keys[i]) };
}

/** Same as normalize_ph_mobile() (017). */
export function normalizePhMobile(raw: string): string | null {
  let digits = raw.replace(/\D/g, "");
  if (/^639\d{9}$/.test(digits)) digits = `0${digits.slice(2)}`;
  return /^09\d{9}$/.test(digits) ? digits : null;
}

function isoDate(raw: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const date = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === raw ? raw : null;
}

export type PatientImportRow = {
  fullName: string;
  mobile: string | null;
  birthDate: string | null;
  sex: "M" | "F" | null;
  seniorPwdId: string | null;
  notes: string | null;
};

export function checkPatientRow(row: Record<string, string>, today: string): { ok: true; value: PatientImportRow } | { ok: false; error: string } {
  const fullName = (row.full_name ?? "").replace(/\s+/g, " ").trim();
  const mobileRaw = (row.mobile ?? "").trim();
  const mobile = mobileRaw ? normalizePhMobile(mobileRaw) : null;
  const birthRaw = (row.birth_date ?? "").trim();
  const sexRaw = (row.sex ?? "").trim().charAt(0).toUpperCase();
  const seniorPwdId = (row.senior_pwd_id ?? "").trim() || null;
  const notes = (row.notes ?? "").trim() || null;
  if (fullName.length < 2 || fullName.length > 120) return { ok: false, error: "name" };
  if (mobileRaw && !mobile) return { ok: false, error: "mobile" };
  if (sexRaw && sexRaw !== "M" && sexRaw !== "F") return { ok: false, error: "sex" };
  if ((seniorPwdId?.length ?? 0) > 40 || (notes?.length ?? 0) > 1000) return { ok: false, error: "too_long" };
  let birthDate: string | null = null;
  if (birthRaw) {
    birthDate = isoDate(birthRaw);
    if (!birthDate || birthDate < "1900-01-01" || birthDate > today) return { ok: false, error: "birth_date" };
  }
  return { ok: true, value: { fullName, mobile, birthDate, sex: (sexRaw || null) as "M" | "F" | null, seniorPwdId, notes } };
}

export type MedicineImportRow = {
  medicine: string;
  generic: string | null;
  lot: string | null;
  expiry: string;
  boxes: number;
  tabletsPerBox: number;
  price: number;
  vatExemptEligible: boolean;
};

const YES = ["", "yes", "y", "true", "1"];
const NO = ["no", "n", "false", "0"];

export function checkMedicineRow(row: Record<string, string>, today: string): { ok: true; value: MedicineImportRow } | { ok: false; error: string } {
  const medicine = (row.medicine_name ?? "").replace(/\s+/g, " ").trim();
  const generic = (row.generic_name ?? "").trim() || null;
  const lot = (row.lot_number ?? "").trim() || null;
  const expiry = isoDate((row.expiry_date ?? "").trim());
  const boxesRaw = (row.boxes ?? "").trim();
  const perBoxRaw = (row.tablets_per_box ?? "").trim();
  const priceRaw = (row.price_per_tablet ?? "").trim();
  const flag = (row.senior_pwd_eligible ?? "").trim().toLowerCase();
  if (!medicine || medicine.length > 120) return { ok: false, error: "name" };
  if ((generic?.length ?? 0) > 120 || (lot?.length ?? 0) > 60) return { ok: false, error: "too_long" };
  if (!expiry || expiry <= today) return { ok: false, error: "expiry" };
  const boxes = /^\d{1,5}$/.test(boxesRaw) ? Number(boxesRaw) : 0;
  const tabletsPerBox = /^\d{1,5}$/.test(perBoxRaw) ? Number(perBoxRaw) : 0;
  if (boxes < 1 || boxes > 10000 || tabletsPerBox < 1 || tabletsPerBox > 10000) return { ok: false, error: "quantity" };
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(priceRaw)) return { ok: false, error: "price" };
  if (!YES.includes(flag) && !NO.includes(flag)) return { ok: false, error: "eligible" };
  return {
    ok: true,
    value: { medicine, generic, lot, expiry, boxes, tabletsPerBox, price: Number(priceRaw), vatExemptEligible: !NO.includes(flag) },
  };
}

export type ImportReport = {
  dryRun: boolean;
  rows: number;
  inserted: number;
  skipped: number;
  errors: { row: number; error: string }[];
};
