/**
 * Room pricing and the Senior Citizen / PWD discount (RA 9994 / RA 10754).
 * Pure and import-free so `node --test` can load it directly, and kept in step
 * with quote_room_stay() and compute_room_bill() in velty_hotel_init.sql: the
 * database is the source of truth, this file is for live previews.
 *
 * SC/PWD room discount, pro-rated per head:
 *   share       = roomTotal * scPwdCount / totalGuests   (= (rate / guests) * SC count)
 *   base        = share / 1.12        (removes the 12% VAT; skipped if not VAT-registered)
 *   vatExempt   = share - base
 *   discount    = base * 20%
 *   netTotal    = roomTotal - vatExempt - discount
 * Each step is rounded to centavos.
 *
 * Example: P5,000 room, 4 guests, 1 senior -> share 1,250.00, base 1,116.07,
 * VAT exempt 133.93, discount 223.21, net 4,642.86.
 */

export type RateCard = {
  weekday_rate: number;
  weekend_rate: number;
  extra_pax_rate: number;
  base_capacity: number;
  max_capacity: number;
};

export type ScPwdInput = {
  roomTotal: number;
  totalGuests: number;
  scPwdCount: number;
  vatRegistered?: boolean;
};

export type ScPwdResult = {
  share: number;
  vatExemptDeduction: number;
  scPwdDiscount: number;
  netTotal: number;
};

export const VAT_RATE = 0.12;
export const SC_PWD_RATE = 0.2;

/** Rounds half away from zero to 2 decimals, like Postgres round(numeric, 2). */
export function round2(value: number): number {
  const cents = Math.round(Math.abs(value) * 100 + 1e-7);
  return (Math.sign(value) * cents) / 100;
}

export function computeScPwdDiscount({ roomTotal, totalGuests, scPwdCount, vatRegistered = true }: ScPwdInput): ScPwdResult {
  if (!Number.isFinite(roomTotal) || roomTotal < 0) throw new Error("invalid_amount");
  if (!Number.isInteger(totalGuests) || totalGuests < 1) throw new Error("invalid_guest_count");
  if (!Number.isInteger(scPwdCount) || scPwdCount < 0 || scPwdCount > totalGuests) throw new Error("invalid_guest_count");
  const share = round2((roomTotal * scPwdCount) / totalGuests);
  const base = vatRegistered ? round2(share / (1 + VAT_RATE)) : share;
  const vatExemptDeduction = round2(share - base);
  const scPwdDiscount = round2(base * SC_PWD_RATE);
  const netTotal = round2(round2(roomTotal) - vatExemptDeduction - scPwdDiscount);
  return { share, vatExemptDeduction, scPwdDiscount, netTotal };
}

/** Friday and Saturday nights are weekend nights. `date` is YYYY-MM-DD. */
export function isWeekendNight(date: string): boolean {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 5 || day === 6;
}

export function nightsBetween(checkIn: string, checkOut: string): string[] {
  const nights: string[] = [];
  const end = new Date(`${checkOut}T00:00:00Z`).getTime();
  for (let t = new Date(`${checkIn}T00:00:00Z`).getTime(); t < end; t += 86_400_000) {
    nights.push(new Date(t).toISOString().slice(0, 10));
  }
  return nights;
}

/** Room total for a stay; mirrors quote_room_stay(). */
export function quoteStay(rate: RateCard, checkIn: string, checkOut: string, adults: number, children: number) {
  const guests = adults + children;
  const extraPax = Math.max(guests - rate.base_capacity, 0);
  const nights = nightsBetween(checkIn, checkOut).map((date) => {
    const weekend = isWeekendNight(date);
    const room = Number(weekend ? rate.weekend_rate : rate.weekday_rate);
    return { date, weekend, amount: round2(room + extraPax * Number(rate.extra_pax_rate)) };
  });
  const total = round2(nights.reduce((sum, n) => sum + n.amount, 0));
  return { nights, extraPax, total, overCapacity: guests > rate.max_capacity || adults < 1 };
}

export function formatPeso(value: number | string | null | undefined): string {
  const n = round2(Number(value ?? 0));
  const text = `₱${Math.abs(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return n < 0 ? `−${text}` : text;
}
