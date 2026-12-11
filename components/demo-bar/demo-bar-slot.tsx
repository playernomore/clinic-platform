import { cookies, headers } from "next/headers";

import { DEMO_COOKIE, MARKETING_HEADER, TENANT_HEADER, isDemoModeEnabled } from "@/lib/tenant";
import { TRIAL_DAYS } from "@/lib/trial";
import { SalesDemoBar } from "./sales-demo-bar";

/** Server wrapper: works out the active tenant, then renders the bar. */
export async function DemoBarSlot() {
  if (!isDemoModeEnabled()) return null;

  const [headerStore, cookieStore] = await Promise.all([headers(), cookies()]);
  if (headerStore.get(MARKETING_HEADER)) return null;

  const activeSlug =
    headerStore.get(TENANT_HEADER) ?? cookieStore.get(DEMO_COOKIE)?.value ?? null;

  return <SalesDemoBar activeSlug={activeSlug} trialDays={TRIAL_DAYS} />;
}
