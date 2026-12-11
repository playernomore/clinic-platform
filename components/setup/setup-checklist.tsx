import Link from "next/link";
import { Check } from "lucide-react";

import { setSetupHiddenAction } from "@/app/app/setup/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSetupProgress, isSetupHidden } from "@/lib/setup/data";
import type { StaffContext } from "@/lib/staff/context";
import { cn } from "@/lib/utils";

/** Dashboard card for the owner until the three setup steps are done. Hidden per device on request. */
export async function SetupChecklist({ ctx }: { ctx: StaffContext }) {
  if (ctx.role !== "owner") return null;
  const progress = await getSetupProgress(ctx);
  if (progress.complete) return null;

  if (await isSetupHidden(ctx)) {
    return (
      <form action={setSetupHiddenAction.bind(null, false)}>
        <button type="submit" className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
          Show setup checklist ({progress.doneCount} of {progress.steps.length} done)
        </button>
      </form>
    );
  }

  const percent = Math.round((progress.doneCount / progress.steps.length) * 100);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Finish setting up your clinic</CardTitle>
        <CardDescription>
          {progress.doneCount} of {progress.steps.length} done · about 5 minutes
        </CardDescription>
        <div
          className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Setup progress"
        >
          <div className="h-full bg-primary" style={{ width: `${percent}%` }} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="divide-y rounded-lg border">
          {progress.steps.map((step, i) => (
            <li key={step.id}>
              <Link
                href={`/app/setup?step=${step.id}`}
                className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-muted/40"
              >
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                    step.done && "border-foreground bg-foreground text-background",
                  )}
                >
                  {step.done ? <Check className="size-3.5" aria-label="Done" /> : i + 1}
                </span>
                <span className="flex-1">
                  <span className={cn("block font-medium", step.done && "text-muted-foreground line-through")}>
                    {step.title}
                  </span>
                  <span className="block text-muted-foreground">{step.description}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild>
            <Link href={`/app/setup?step=${progress.next}`}>
              {progress.doneCount === 0 ? "Start setup" : "Continue setup"}
            </Link>
          </Button>
          <form action={setSetupHiddenAction.bind(null, true)}>
            <Button type="submit" variant="ghost" size="sm">
              Hide checklist
            </Button>
          </form>
        </div>
      </CardContent>
    </Card>
  );
}
