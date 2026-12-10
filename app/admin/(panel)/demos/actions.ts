"use server";

import { redirect } from "next/navigation";

import { getPlatformAdmin } from "@/lib/admin/auth";
import { resetDemo } from "@/lib/admin/demos";

/** Reset one public demo. The result comes back as ?ok= / ?error=. */
export async function resetDemoAction(formData: FormData): Promise<void> {
  const admin = await getPlatformAdmin();
  if (!admin) redirect("/admin/login?denied=1");
  const result = await resetDemo(admin, String(formData.get("demo") ?? ""));
  redirect(`/admin/demos?${result.ok ? "ok" : "error"}=${encodeURIComponent(result.message)}`);
}
