import type { HmoClaimStatus, PaymentMethod, VisitBillRow } from "@/types/database";

/** ₱1,234.50 */
export function peso(n: number | string): string {
  return `₱${Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const PAYMENT_METHODS: { id: PaymentMethod; label: string }[] = [
  { id: "cash", label: "Cash" },
  { id: "ewallet", label: "GCash / Maya" },
  { id: "card", label: "Card" },
  { id: "hmo", label: "HMO only" },
  { id: "mixed", label: "HMO + patient pays the rest" },
  { id: "unpaid", label: "Not paid yet" },
];

export const CLAIM_LABEL: Record<HmoClaimStatus, string> = {
  pending: "Claim pending",
  submitted: "Claim submitted",
  paid: "HMO paid",
  denied: "HMO denied",
};

export const BILL_FILTERS = [
  { id: "all", label: "All live bills" },
  { id: "unpaid", label: "Balance due" },
  { id: "senior", label: "Senior/PWD" },
  { id: "hmo_pending", label: "HMO claim pending" },
  { id: "hmo_submitted", label: "HMO claim submitted" },
  { id: "hmo_paid", label: "HMO paid" },
  { id: "hmo_denied", label: "HMO denied" },
  { id: "voided", label: "Voided" },
] as const;
export type BillFilter = (typeof BILL_FILTERS)[number]["id"];

export function parseBillFilter(raw: unknown): BillFilter {
  return BILL_FILTERS.some((f) => f.id === raw) ? (raw as BillFilter) : "all";
}

export function methodLabel(method: PaymentMethod): string {
  if (method === "online") return "Paid online";
  return PAYMENT_METHODS.find((m) => m.id === method)?.label ?? method;
}

/** A bill with the patient's name for the log (never written to files or URLs). */
export type BillListItem = VisitBillRow & { patient_name: string };

export type BillTotals = {
  bills: number;
  gross: number;
  discounts: number;
  vatExempt: number;
  seniorPwdBills: number;
  hmoReceivable: number;
  hmoPaid: number;
  collected: number;
  balance: number;
};

export function billMatches(bill: VisitBillRow, filter: BillFilter): boolean {
  if (filter === "voided") return bill.voided_at !== null;
  if (bill.voided_at !== null) return false;
  switch (filter) {
    case "unpaid":
      return Number(bill.paid_php) < Number(bill.patient_due_php);
    case "senior":
      return bill.senior_pwd_id !== null;
    case "hmo_pending":
      return bill.hmo_claim_status === "pending";
    case "hmo_submitted":
      return bill.hmo_claim_status === "submitted";
    case "hmo_paid":
      return bill.hmo_claim_status === "paid";
    case "hmo_denied":
      return bill.hmo_claim_status === "denied";
    default:
      return true;
  }
}

/** Totals over live (not voided) bills, in centavos to avoid float drift. */
export function billTotals(bills: VisitBillRow[]): BillTotals {
  const c = (n: number | string) => Math.round(Number(n) * 100);
  const t = { bills: 0, gross: 0, discounts: 0, vatExempt: 0, seniorPwdBills: 0, hmoReceivable: 0, hmoPaid: 0, collected: 0, balance: 0 };
  for (const bill of bills) {
    if (bill.voided_at) continue;
    t.bills += 1;
    t.gross += c(bill.gross_php);
    t.discounts += c(bill.discount_php);
    t.vatExempt += c(bill.vat_exempt_php);
    if (bill.senior_pwd_id) t.seniorPwdBills += 1;
    if (bill.hmo_claim_status === "pending" || bill.hmo_claim_status === "submitted") t.hmoReceivable += c(bill.hmo_covered_php);
    if (bill.hmo_claim_status === "paid") t.hmoPaid += c(bill.hmo_covered_php);
    t.collected += c(bill.paid_php);
    t.balance += c(bill.patient_due_php) - c(bill.paid_php);
  }
  const p = (n: number) => n / 100;
  return {
    bills: t.bills,
    seniorPwdBills: t.seniorPwdBills,
    gross: p(t.gross),
    discounts: p(t.discounts),
    vatExempt: p(t.vatExempt),
    hmoReceivable: p(t.hmoReceivable),
    hmoPaid: p(t.hmoPaid),
    collected: p(t.collected),
    balance: p(t.balance),
  };
}
