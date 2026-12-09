export type PlanTier = "starter" | "growth" | "multibranch";

export interface PlanInfo {
  tier: PlanTier;
  name: string;
  blurb: string;
  features: string[];
}

/** Prices are quoted by the assigned VELTY rep; set them here when final. */
export const PLANS: PlanInfo[] = [
  { tier: "starter", name: "Starter", blurb: "One counter, one branch", features: ["FEFO batches & box-to-piece", "Senior/PWD checkout", "10 GB receipt storage"] },
  { tier: "growth", name: "Growth", blurb: "Busier drugstores", features: ["Everything in Starter", "Senior/PWD & Rx logbook export", "More counters"] },
  { tier: "multibranch", name: "Multi-Branch", blurb: "Chains and multiple outlets", features: ["Everything in Growth", "Multiple branches", "Priority support"] },
];

export function hasLogbookAccess(store: { plan_tier: string; has_logbook_export: boolean }): boolean {
  return store.has_logbook_export || store.plan_tier === "growth" || store.plan_tier === "multibranch";
}
