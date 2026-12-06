"use client";

import { useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { PLAN_LIST } from "@/lib/plans";
import { enterDemo } from "./actions";

/** Demo mode only: open the clinic app as a package's demo owner. */
export function DemoEntry() {
  const next = useSearchParams().get("next") ?? "/app";
  return (
    <div className="grid gap-2 rounded-md border bg-muted/40 p-3">
      <p className="text-sm font-medium">Try the clinic app with demo data</p>
      <div className="grid grid-cols-3 gap-2">
        {PLAN_LIST.map((plan) => (
          <form key={plan.tier} action={enterDemo}>
            <input type="hidden" name="tier" value={plan.tier} />
            <input type="hidden" name="next" value={next} />
            <Button type="submit" variant="outline" size="sm" className="w-full" title={plan.name}>
              Package {plan.tier}
            </Button>
          </form>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Fictional patients, kept in memory only. Resets daily.</p>
    </div>
  );
}
