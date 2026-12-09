"use client";

import { useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { PLAN_LIST } from "@/lib/plans";
import { demoSignIn, enterDemo } from "./actions";

/**
 * Demo mode only: open the clinic app as a package's demo owner.
 * "memory": no Supabase, fictional data held in memory.
 * "hosted": signs in to the seeded demo accounts on the hosted database.
 */
export function DemoEntry({ mode }: { mode: "memory" | "hosted" }) {
  const params = useSearchParams();
  const next = params.get("next") ?? "/app";
  const failed = params.get("demo_error") === "1";
  const action = mode === "hosted" ? demoSignIn : enterDemo;
  return (
    <div className="grid gap-2 rounded-md border bg-muted/40 p-3">
      <p className="text-sm font-medium">Try the clinic app with demo data</p>
      <div className="grid grid-cols-3 gap-2">
        {PLAN_LIST.map((plan) => (
          <form key={plan.tier} action={action}>
            <input type="hidden" name="tier" value={plan.tier} />
            <input type="hidden" name="next" value={next} />
            <Button type="submit" variant="outline" size="sm" className="w-full" title={plan.name}>
              Package {plan.tier}
            </Button>
          </form>
        ))}
      </div>
      {failed && (
        <p className="text-xs text-destructive" role="alert">
          The demo sign-in failed. Please try again.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {mode === "hosted"
          ? "Fictional patients in a shared demo clinic. Other visitors may see your changes."
          : "Fictional patients, kept in memory only. Resets daily."}
      </p>
    </div>
  );
}
