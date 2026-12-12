import { Suspense } from "react";
import { redirect } from "next/navigation";

import { requireStaffContext } from "@/lib/staff/context";

/** Settings opens on the website for owners and on "My profile" for everyone else. */
export default function SettingsHome() {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Opening settings…</p>}>
      <ToFirstPage />
    </Suspense>
  );
}

async function ToFirstPage(): Promise<null> {
  const ctx = await requireStaffContext();
  redirect(ctx.role === "owner" ? "/app/settings/site" : "/app/settings/profile");
}
