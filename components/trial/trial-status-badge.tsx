import { Badge } from "@/components/ui/badge";
import { trialInfo } from "@/lib/trial";
import type { ClinicStatus } from "@/types/database";

/** Active / Suspended / Trial · 9 days left / Grace · 3 days left / Trial ended, for the /admin clinic list and page. */
export function TrialStatusBadge({
  status,
  trialEndsAt,
  now,
}: {
  status: ClinicStatus;
  trialEndsAt: string | null;
  now: Date;
}) {
  if (status === "active") return <Badge variant="secondary">Active</Badge>;
  if (status === "suspended") return <Badge variant="destructive">Suspended</Badge>;
  const info = trialInfo({ status, trial_ends_at: trialEndsAt }, now);
  if (info.state === "running") {
    return (
      <Badge variant="outline" className={info.warn ? "border-amber-300 bg-amber-50 text-amber-900" : "border-sky-300 bg-sky-50 text-sky-900"}>
        Trial · {info.daysLeft} day{info.daysLeft === 1 ? "" : "s"} left
      </Badge>
    );
  }
  if (info.state === "grace") {
    return (
      <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
        Grace · {info.daysLeft} day{info.daysLeft === 1 ? "" : "s"} left
      </Badge>
    );
  }
  return <Badge variant="destructive">Trial ended</Badge>;
}
