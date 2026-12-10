"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getPlatformAdmin } from "@/lib/admin/auth";
import { runStudioAction, type StudioAction } from "@/lib/products/studio";

/**
 * Control center actions on a VELTYStudio studio. The result comes back as
 * ?ok= / ?error= on the studio page.
 */
export async function studioAction(studioId: string, formData: FormData): Promise<void> {
  const admin = await getPlatformAdmin();
  if (!admin) redirect("/admin/login?denied=1");

  const kind = String(formData.get("action") ?? "");
  let action: StudioAction | null = null;
  if (kind === "extend_trial") {
    const days = Number(formData.get("days"));
    if (Number.isInteger(days) && days >= 1 && days <= 30) action = { action: "extend_trial", days };
  } else if (kind === "mark_paid" || kind === "reactivate") {
    action = { action: kind };
  } else if (kind === "suspend") {
    // Typed confirmation: the studio's web address.
    if (String(formData.get("confirm") ?? "").trim().toLowerCase() !== String(formData.get("slug") ?? "")) {
      redirect(`/admin/studios/${studioId}?error=${encodeURIComponent("Type the studio's web address to suspend it.")}`);
    }
    action = { action: "suspend" };
  }
  if (!action) redirect(`/admin/studios/${studioId}?error=${encodeURIComponent("Unknown action.")}`);

  const result = await runStudioAction(admin, studioId, action);
  revalidatePath("/admin/studios");
  redirect(`/admin/studios/${studioId}?${result.ok ? "ok" : "error"}=${encodeURIComponent(result.message)}`);
}
