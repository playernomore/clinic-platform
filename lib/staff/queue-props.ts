import "server-only";

import { branchPrefixes } from "@/lib/queue/rules";
import type { StaffContext } from "./context";

/** Branch, doctor and HMO lists for the queue screens, from theme_config. */
export function queueOptions(ctx: StaffContext) {
  const prefixes = branchPrefixes(ctx.theme.branches.map((branch) => branch.name));
  const branchName = new Map(ctx.theme.branches.map((branch) => [branch.id, branch.name]));
  return {
    prefixes,
    branches: ctx.theme.branches.map((branch) => ({ name: branch.name, prefix: prefixes[branch.name] ?? null })),
    doctors: ctx.theme.doctors.map((doctor) => ({
      name: doctor.name,
      branches: doctor.branches.map((id) => branchName.get(id)).filter((name): name is string => !!name),
    })),
    hmos: ctx.theme.hmos,
  };
}
