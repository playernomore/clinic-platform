import { cookies, headers } from "next/headers";

import { DEMO_COOKIE, TENANT_HEADER, isDemoModeEnabled } from "@/lib/tenant";
import { SalesDemoBar } from "./sales-demo-bar";

/** Server wrapper: works out the active tenant, then renders the bar. */
export async function DemoBarSlot() {
  if (!isDemoModeEnabled()) return null;

  const [headerStore, cookieStore] = await Promise.all([headers(), cookies()]);
  const activeSlug =
    headerStore.get(TENANT_HEADER) ?? cookieStore.get(DEMO_COOKIE)?.value ?? null;

  return <SalesDemoBar activeSlug={activeSlug} />;
}
