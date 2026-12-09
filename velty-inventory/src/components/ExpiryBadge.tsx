import { daysUntil, expiryStatus } from "../lib/expiry";
import { formatDate } from "../lib/format";

const STYLES = {
  expired: "bg-red-100 text-red-800 ring-red-300",
  near: "bg-amber-100 text-amber-900 ring-amber-300",
  ok: "bg-emerald-50 text-emerald-800 ring-emerald-200",
};

export function ExpiryBadge({ expiry }: { expiry: string | null }) {
  if (!expiry) return <span className="text-xs text-slate-400">No sellable lot</span>;
  const status = expiryStatus(expiry);
  const days = daysUntil(expiry);
  const label = status === "expired" ? "Expired" : status === "near" ? `${days}d left` : `Exp ${formatDate(expiry)}`;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${STYLES[status]}`} title={`Expiry ${formatDate(expiry)}`}>
      {label}
    </span>
  );
}
