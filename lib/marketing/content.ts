import { ADDONS } from "@/lib/plans";

/** Paid add-ons shown on the sales page, on top of every package. */
export const SALES_ADDONS = [
  {
    key: "sms",
    name: ADDONS.sms.name,
    price: "≈ ₱0.56",
    unit: "per text",
    blurb: "Booking confirmations and day-before reminders by SMS, so fewer patients forget their slot.",
  },
  {
    key: "reports",
    name: ADDONS.reports.name,
    price: `₱${ADDONS.reports.monthlyPricePhp.toLocaleString("en-PH")}`,
    unit: "per month",
    blurb: "Visits, no-shows, busiest hours, doctor and branch performance, with CSV export.",
  },
  {
    key: "billing",
    name: "Billing",
    price: "₱990",
    unit: "per month",
    blurb: "HMO and Senior/PWD 20% billing logs per visit, claim status tracking and CSV export.",
  },
] as const;

export const FAQS = [
  {
    q: "Is there a setup fee?",
    a: "No. Every package has ₱0 setup. Package A is month-to-month, Package B is a 6-month term and Package C is a 12-month term.",
  },
  {
    q: "Who owns our patient records?",
    a: "Your clinic does. Records are stored per clinic, opened only through short-lived secure links, and you can export any patient's full chart as a ZIP in one click.",
  },
  {
    q: "Is VELTYCare compliant with the Data Privacy Act (RA 10173)?",
    a: "VELTYCare is built for it: every clinic's data is walled off from other clinics, staff see only their own clinic, and an audit trail records who viewed, changed or exported records.",
  },
  {
    q: "Can we use our own domain name?",
    a: "Yes, on Packages B and C (for example www.yourclinic.ph). Package A clinics get a free address on the VELTYCare domain.",
  },
  {
    q: "Can we upgrade later?",
    a: "Yes. Move from A to B or C at any time as you add doctors, staff or branches. Your patients, charts and website carry over.",
  },
  {
    q: "Do the add-ons come with Package C?",
    a: "No. SMS, Reports and Billing are sold separately on top of any package, so every clinic pays only for what it uses.",
  },
] as const;
