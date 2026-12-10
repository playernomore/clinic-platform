import Link from "next/link";

import { PLANS } from "@/lib/plans";
import { type TrialInfo, formatTrialDate } from "@/lib/trial";
import type { PlanTier } from "@/types/database";
import { cn } from "@/lib/utils";

/** Shown across /app while a clinic is on its free trial, during the 7-day grace, and once it is locked. */
export function TrialBanner({ info, tier }: { info: Exclude<TrialInfo, { state: "none" }>; tier: PlanTier }) {
  const plan = `Package ${tier} (${PLANS[tier].name})`;
  if (info.state === "grace") {
    return (
      <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
        <strong className="font-semibold">Your free trial ended on {formatTrialDate(info.endsAt)}.</strong> Everything still
        works for {info.daysLeft} more day{info.daysLeft === 1 ? "" : "s"}. From {formatTrialDate(info.locksAt)} your website
        and online booking turn off until you subscribe.{" "}
        <Link href="/app/subscription" className="font-medium underline underline-offset-4">
          Subscribe to {plan}
        </Link>
      </div>
    );
  }
  if (info.state === "ended") {
    return (
      <div role="status" className="border-b border-red-200 bg-red-50 px-4 py-2 text-center text-sm text-red-900">
        <strong className="font-semibold">Your free trial ended on {formatTrialDate(info.endsAt)}.</strong> Your website and
        online booking are off and new patients or records can&apos;t be added. You can still view charts and export patient
        data.{" "}
        <Link href="/app/subscription" className="font-medium underline underline-offset-4">
          Subscribe to {plan}
        </Link>
      </div>
    );
  }
  return (
    <div
      role="status"
      className={cn(
        "border-b px-4 py-2 text-center text-sm",
        info.warn ? "border-amber-200 bg-amber-50 text-amber-900" : "border-sky-200 bg-sky-50 text-sky-900",
      )}
    >
      Free trial of {plan}:{" "}
      <strong className="font-semibold">
        {info.daysLeft} day{info.daysLeft === 1 ? "" : "s"} left
      </strong>{" "}
      (ends {formatTrialDate(info.endsAt)}). Trial storage is 1 GB.{" "}
      <Link href="/app/subscription" className="font-medium underline underline-offset-4">
        See packages and subscribe
      </Link>
    </div>
  );
}
