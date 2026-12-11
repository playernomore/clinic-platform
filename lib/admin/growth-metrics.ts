/**
 * Growth metrics for the Control Panel's /admin/growth, worked out from plain
 * account and payment records (lib/admin/growth.ts loads them from each app).
 * Pure functions: no database, so the numbers are easy to check.
 *
 * Definitions (shown on the page too):
 *   - Sign-up: an account created in the app (self-serve or added by VELTY).
 *   - Active trial: on its 14-day trial or the 7 days of grace after it, never paid.
 *   - Paying: has paid (or was marked paid) and is not suspended or locked.
 *     A paid account up to 7 days past its paid period is still counted, as "overdue".
 *   - MRR: each paying account's last payment spread per month (annual / 12),
 *     or its list price when it was marked paid without a payment record.
 *   - Trial-to-paid: trials that paid, out of trials that are decided
 *     (paid, or ended without paying). Trials still running are left out.
 *   - Churned: a paying account that was suspended or locked.
 *   - Revenue: money recorded as received, in the month it was paid
 *     (online payments, Mark paid records and paid invoices).
 */

export type GrowthProduct = "care" | "studio" | "erp";

export const GROWTH_PRODUCTS: { key: GrowthProduct; name: string; customers: string }[] = [
  { key: "care", name: "Clinic App", customers: "clinics" },
  { key: "studio", name: "Photo Studio App", customers: "studios" },
  { key: "erp", name: "Business Management App", customers: "businesses" },
];

export type GrowthState =
  /** On the free trial or its grace days, never paid. */
  | "trial"
  /** Trial ended without paying (locked or suspended). */
  | "trial_ended"
  /** Paid and current. */
  | "paying"
  /** Paid before, period ended, inside the 7 days of grace. */
  | "overdue"
  /** Paid before, now suspended or locked. */
  | "churned";

export type GrowthAccount = {
  product: GrowthProduct;
  id: string;
  name: string;
  href: string;
  createdAt: Date;
  /** Started on a free trial (self-serve sign-up or a trial VELTY gave). */
  fromTrial: boolean;
  /** How it signed up, for the lead source card. */
  source: "website_trial" | "added_by_velty";
  state: GrowthState;
  /** List price per month, used when there is no payment record. */
  listMonthlyPhp: number;
  /** When it stopped paying (suspension date, or paid-until + grace). */
  churnedAt: Date | null;
};

export type GrowthPayment = {
  product: GrowthProduct;
  accountId: string;
  amountPhp: number;
  /** Months the payment covers (1 monthly, 12 annual). */
  months: number;
  paidAt: Date;
  kind: "online" | "manual" | "invoice";
};

export type MonthRow = {
  /** First instant of the month in Manila. */
  start: Date;
  label: string;
  signups: Record<GrowthProduct, number>;
  newPaying: Record<GrowthProduct, number>;
  churned: Record<GrowthProduct, number>;
  revenue: Record<GrowthProduct, number>;
};

export type ProductSummary = {
  product: GrowthProduct;
  accounts: number;
  trials: number;
  paying: number;
  overdue: number;
  churned: number;
  trialEnded: number;
  mrrPhp: number;
  conversion: Conversion;
};

export type Conversion = { converted: number; decided: number; rate: number | null };

export type GrowthReport = {
  months: MonthRow[];
  products: ProductSummary[];
  total: Omit<ProductSummary, "product">;
  signupsThisMonth: number;
  signupsLastMonth: number;
  revenueThisMonth: number;
  revenueLastMonth: number;
  churned30d: number;
  /** Churned in the last 30 days out of (paying now + those churned). */
  churnRate30d: number | null;
  /** Median days from sign-up to first payment, for trials that paid. */
  medianDaysToPay: number | null;
};

const DAY_MS = 86_400_000;
const MANILA_MS = 8 * 3_600_000;

function zero(): Record<GrowthProduct, number> {
  return { care: 0, studio: 0, erp: 0 };
}

/** Start of the Manila month `offset` months from the one holding `now` (UTC+8, no DST). */
export function manilaMonth(now: Date, offset = 0): Date {
  const manila = new Date(now.getTime() + MANILA_MS);
  return new Date(Date.UTC(manila.getUTCFullYear(), manila.getUTCMonth() + offset, 1) - MANILA_MS);
}

function monthLabel(start: Date): string {
  const month = start.toLocaleDateString("en-PH", { month: "short", timeZone: "Asia/Manila" });
  const year = new Date(start.getTime() + MANILA_MS).getUTCFullYear() % 100;
  return `${month} '${String(year).padStart(2, "0")}`;
}

function isPaid(state: GrowthState): boolean {
  return state === "paying" || state === "overdue";
}

/** Each account's payments, newest first. */
function paymentsByAccount(payments: GrowthPayment[]): Map<string, GrowthPayment[]> {
  const map = new Map<string, GrowthPayment[]>();
  for (const payment of payments) {
    if (payment.kind === "invoice") continue; // invoices can be one-off fees: not used for MRR or first payment
    const key = `${payment.product}:${payment.accountId}`;
    const list = map.get(key) ?? [];
    list.push(payment);
    map.set(key, list);
  }
  for (const list of map.values()) list.sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime());
  return map;
}

export function accountMrr(account: GrowthAccount, payments: GrowthPayment[] | undefined): number {
  if (!isPaid(account.state)) return 0;
  const last = payments?.[0];
  if (!last) return account.listMonthlyPhp;
  return Math.round(last.amountPhp / Math.max(1, last.months));
}

function conversion(accounts: GrowthAccount[], firstPaid: Map<string, Date>): Conversion {
  let converted = 0;
  let decided = 0;
  for (const account of accounts) {
    if (!account.fromTrial) continue;
    const paid = isPaid(account.state) || account.state === "churned" || firstPaid.has(`${account.product}:${account.id}`);
    if (paid) [converted, decided] = [converted + 1, decided + 1];
    else if (account.state === "trial_ended") decided += 1;
  }
  return { converted, decided, rate: decided ? converted / decided : null };
}

export function buildGrowthReport(accounts: GrowthAccount[], payments: GrowthPayment[], now: Date, monthCount = 12): GrowthReport {
  const byAccount = paymentsByAccount(payments);
  const firstPaid = new Map<string, Date>();
  for (const [key, list] of byAccount) firstPaid.set(key, list[list.length - 1].paidAt);

  const months: MonthRow[] = [];
  for (let i = monthCount - 1; i >= 0; i--) {
    const start = manilaMonth(now, -i);
    months.push({ start, label: monthLabel(start), signups: zero(), newPaying: zero(), churned: zero(), revenue: zero() });
  }
  const first = months[0].start.getTime();
  const indexOf = (date: Date | null | undefined): number => {
    if (!date || date.getTime() < first || date.getTime() > now.getTime()) return -1;
    for (let i = months.length - 1; i >= 0; i--) if (date.getTime() >= months[i].start.getTime()) return i;
    return -1;
  };

  for (const account of accounts) {
    const key = `${account.product}:${account.id}`;
    const s = indexOf(account.createdAt);
    if (s >= 0) months[s].signups[account.product] += 1;
    const p = indexOf(firstPaid.get(key));
    if (p >= 0) months[p].newPaying[account.product] += 1;
    if (account.state === "churned") {
      const c = indexOf(account.churnedAt);
      if (c >= 0) months[c].churned[account.product] += 1;
    }
  }
  for (const payment of payments) {
    const i = indexOf(payment.paidAt);
    if (i >= 0) months[i].revenue[payment.product] += payment.amountPhp;
  }

  const products: ProductSummary[] = GROWTH_PRODUCTS.map(({ key }) => {
    const list = accounts.filter((account) => account.product === key);
    return {
      product: key,
      accounts: list.length,
      trials: list.filter((a) => a.state === "trial").length,
      paying: list.filter((a) => isPaid(a.state)).length,
      overdue: list.filter((a) => a.state === "overdue").length,
      churned: list.filter((a) => a.state === "churned").length,
      trialEnded: list.filter((a) => a.state === "trial_ended").length,
      mrrPhp: list.reduce((sum, a) => sum + accountMrr(a, byAccount.get(`${a.product}:${a.id}`)), 0),
      conversion: conversion(list, firstPaid),
    };
  });
  const total = {
    accounts: accounts.length,
    trials: products.reduce((n, p) => n + p.trials, 0),
    paying: products.reduce((n, p) => n + p.paying, 0),
    overdue: products.reduce((n, p) => n + p.overdue, 0),
    churned: products.reduce((n, p) => n + p.churned, 0),
    trialEnded: products.reduce((n, p) => n + p.trialEnded, 0),
    mrrPhp: products.reduce((n, p) => n + p.mrrPhp, 0),
    conversion: conversion(accounts, firstPaid),
  };

  const sum = (r: Record<GrowthProduct, number>) => r.care + r.studio + r.erp;
  const thisMonth = months[months.length - 1];
  const lastMonth = months[months.length - 2];
  const since = now.getTime() - 30 * DAY_MS;
  const churned30d = accounts.filter(
    (a) => a.state === "churned" && a.churnedAt && a.churnedAt.getTime() >= since && a.churnedAt.getTime() <= now.getTime(),
  ).length;
  const base = total.paying + churned30d;

  const daysToPay = accounts
    .filter((a) => a.fromTrial && firstPaid.has(`${a.product}:${a.id}`))
    .map((a) => (firstPaid.get(`${a.product}:${a.id}`)!.getTime() - a.createdAt.getTime()) / DAY_MS)
    .filter((d) => d >= 0)
    .sort((a, b) => a - b);
  const median = daysToPay.length
    ? daysToPay.length % 2
      ? daysToPay[(daysToPay.length - 1) / 2]
      : (daysToPay[daysToPay.length / 2 - 1] + daysToPay[daysToPay.length / 2]) / 2
    : null;

  return {
    months,
    products,
    total,
    signupsThisMonth: sum(thisMonth.signups),
    signupsLastMonth: lastMonth ? sum(lastMonth.signups) : 0,
    revenueThisMonth: sum(thisMonth.revenue),
    revenueLastMonth: lastMonth ? sum(lastMonth.revenue) : 0,
    churned30d,
    churnRate30d: base ? churned30d / base : null,
    medianDaysToPay: median === null ? null : Math.round(median),
  };
}
