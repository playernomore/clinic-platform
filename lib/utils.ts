import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const GIB = 1024 ** 3;

/** Formats a byte count as GB with one decimal, e.g. 16106127360 -> "15 GB". */
export function formatGigabytes(bytes: number): string {
  const gb = bytes / GIB;
  return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
}

/** Formats a peso amount, e.g. 2490 -> "₱2,490". */
export function formatPeso(amount: number): string {
  return `₱${amount.toLocaleString("en-PH")}`;
}
