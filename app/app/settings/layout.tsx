import { Suspense } from "react";

import { SettingsNav, type SettingsRole } from "@/components/settings/settings-nav";
import { getStaffContext } from "@/lib/staff/context";

/** 032: every settings page shares one menu (Website, Staff, Audit log, Privacy, Backup, Add-ons…). */
export default function SettingsLayout({ children }: LayoutProps<"/app/settings">) {
  return (
    <>
      <div className="mx-auto max-w-5xl">
        <Suspense fallback={<div className="mb-6 h-10 border-b" />}>
          <Menu />
        </Suspense>
      </div>
      {children}
    </>
  );
}

async function Menu() {
  const ctx = await getStaffContext();
  const role: SettingsRole | null = !ctx ? null : ctx.role === "owner" ? "owner" : ctx.role === "doctor" ? "clinician" : "staff";
  return <SettingsNav role={role} />;
}
