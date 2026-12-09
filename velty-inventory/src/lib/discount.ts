/**
 * Senior Citizen (RA 9994) / PWD (RA 10754) checkout math, done in centavos so
 * the counter shows exactly what complete_pos_sale stores.
 *
 * For lines whose product is is_vat_exempt_eligible, when a discount applies:
 *   VAT-exempt price     = eligible gross / 1.12
 *   VAT deduction        = eligible gross - VAT-exempt price
 *   20% SC/PWD discount  = VAT-exempt price * 0.20
 *   Net payable          = gross - VAT deduction - SC/PWD discount
 * Rounding matches Postgres round(x, 2) (half away from zero).
 */
export type DiscountType = "none" | "senior_citizen" | "pwd";

export interface PricedLine {
  quantity: number;
  unitPrice: number;
  isVatExemptEligible: boolean;
}

export interface SaleTotals {
  gross: number;
  eligibleGross: number;
  vatExemptPrice: number;
  vatExemptDeduction: number;
  scPwdDiscount: number;
  netPayable: number;
}

export const VAT_DIVISOR = 1.12;
export const SC_PWD_RATE = 0.2;

export function toCents(pesos: number): number {
  return Math.round(pesos * 100);
}

export function lineTotalCents(line: PricedLine): number {
  return line.quantity * toCents(line.unitPrice);
}

export function computeSaleTotals(lines: PricedLine[], discountType: DiscountType): SaleTotals {
  let gross = 0;
  let eligible = 0;
  for (const line of lines) {
    const total = lineTotalCents(line);
    gross += total;
    if (discountType !== "none" && line.isVatExemptEligible) eligible += total;
  }
  // eligible / 1.12 in centavos == eligible * 100 / 112; ties land on exact .5.
  const vatExempt = eligible > 0 ? Math.round((eligible * 100) / 112) : 0;
  const vatDeduction = eligible - vatExempt;
  // * 0.20 == / 5, which never produces a .5 tie.
  const scPwd = Math.round(vatExempt / 5);
  return {
    gross: gross / 100,
    eligibleGross: eligible / 100,
    vatExemptPrice: vatExempt / 100,
    vatExemptDeduction: vatDeduction / 100,
    scPwdDiscount: scPwd / 100,
    netPayable: (gross - vatDeduction - scPwd) / 100,
  };
}

export const DISCOUNT_LABELS: Record<DiscountType, string> = {
  none: "No discount",
  senior_citizen: "Senior Citizen",
  pwd: "PWD",
};
