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
    name: ADDONS.billing.name,
    price: `₱${ADDONS.billing.monthlyPricePhp.toLocaleString("en-PH")}`,
    unit: "per month",
    blurb: "HMO and Senior/PWD 20% billing logs per visit, claim status tracking and CSV export.",
  },
] as const;

export const PRICING_NOTES = [
  "No contract on any package: pay monthly or yearly, and cancel anytime.",
  "₱0 setup fee on every package.",
  "Add-ons work with every package, Package C included, and can be switched on or off anytime.",
  "Email booking confirmations and reminders are free on every package.",
] as const;

export const FAQS = [
  {
    q: "How much does VELTY Care cost?",
    a: "It depends on how many doctors, staff and branches you have. Book a demo and we'll send you the package and pricing that fit your clinic.",
  },
  {
    q: "Who owns our patient records?",
    a: "Your clinic does. Records are stored per clinic, opened only through short-lived secure links, and you can export any patient's full chart as a ZIP in one click.",
  },
  {
    q: "Is VELTY Care compliant with the Data Privacy Act (RA 10173)?",
    a: "VELTY Care is built for it: every clinic's data is walled off from other clinics, staff see only their own clinic, and an audit trail records who viewed, changed or exported records.",
  },
  {
    q: "Can we use our own domain name?",
    a: "Yes, on our larger packages (for example www.yourclinic.ph). Every clinic also gets a free address on the VELTY Care domain.",
  },
  {
    q: "Can we upgrade later?",
    a: "Yes. Move up a package at any time as you add doctors, staff or branches. Your patients, charts and website carry over.",
  },
] as const;
