const MANILA = "Asia/Manila";

const timeFormat = new Intl.DateTimeFormat("en-PH", { timeZone: MANILA, hour: "numeric", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("en-PH", { timeZone: MANILA, month: "short", day: "numeric", year: "numeric" });
const longDayFormat = new Intl.DateTimeFormat("en-PH", { timeZone: MANILA, weekday: "long", month: "long", day: "numeric" });

/** "9:30 AM" in Manila time. */
export function formatManilaTime(iso: string): string {
  return timeFormat.format(new Date(iso));
}

/** "Dec 5, 2026" in Manila time. */
export function formatManilaDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

/** "Saturday, December 5". */
export function formatManilaDay(date: Date): string {
  return longDayFormat.format(date);
}

/** Whole years between a YYYY-MM-DD birth date and `now`. */
export function ageOn(birthDate: string | null, now: Date): number | null {
  if (!birthDate) return null;
  const [y, m, d] = birthDate.split("-").map(Number);
  if (!y || !m || !d) return null;
  const today = new Date(now.getTime() + 8 * 3600 * 1000); // Manila calendar
  let age = today.getUTCFullYear() - y;
  if (today.getUTCMonth() + 1 < m || (today.getUTCMonth() + 1 === m && today.getUTCDate() < d)) age -= 1;
  return age >= 0 ? age : null;
}

/** "5 min", "1 hr 10 min". */
export function formatMinutes(totalMinutes: number): string {
  const minutes = Math.max(0, Math.floor(totalMinutes));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

/** 09171234567 -> "0917 123 4567". */
export function formatMobile(mobile: string | null): string | null {
  if (!mobile) return null;
  return /^09\d{9}$/.test(mobile) ? `${mobile.slice(0, 4)} ${mobile.slice(4, 7)} ${mobile.slice(7)}` : mobile;
}
