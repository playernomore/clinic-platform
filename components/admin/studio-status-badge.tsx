import { Badge } from "@/components/ui/badge";
import { studioTrialDaysLeft, type ControlStudio } from "@/lib/products/studio";

/** Active / Suspended / Trial · 9 days left / Trial ended, for VELTYStudio studios in the control center. */
export function StudioStatusBadge({ studio, now }: { studio: ControlStudio; now: Date }) {
  if (studio.status === "suspended") return <Badge variant="destructive">Suspended</Badge>;
  const days = studioTrialDaysLeft(studio, now);
  if (days === null) return <Badge variant="secondary">Active</Badge>;
  if (days > 0) {
    return (
      <Badge
        variant="outline"
        className={days <= 3 ? "border-amber-300 bg-amber-50 text-amber-900" : "border-sky-300 bg-sky-50 text-sky-900"}
      >
        Trial · {days} day{days === 1 ? "" : "s"} left
      </Badge>
    );
  }
  return <Badge variant="destructive">Trial ended</Badge>;
}
