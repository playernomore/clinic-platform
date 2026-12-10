import type { Booking, Room } from "./api";

export const STATUS_STYLE: Record<Booking["status"], { bar: string; label: string }> = {
  pending_deposit: { bar: "bg-amber-100 text-amber-900 ring-amber-300 border-dashed border", label: "Deposit to verify" },
  confirmed: { bar: "bg-sky-100 text-sky-900 ring-sky-300", label: "Confirmed" },
  checked_in: { bar: "bg-brand-600 text-white ring-brand-700", label: "Checked in" },
  checked_out: { bar: "bg-stone-200 text-stone-600 ring-stone-300", label: "Checked out" },
  cancelled: { bar: "bg-stone-100 text-stone-400 ring-stone-200", label: "Cancelled" },
};

export const HK_DOT: Record<Room["housekeeping_status"], string> = {
  clean: "bg-emerald-500",
  dirty: "bg-red-500",
  inspecting: "bg-amber-400",
  maintenance: "bg-stone-500",
};
