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
  } else if (kind === "record_payment") {
    const cycle = formData.get("cycle") === "annual" ? "annual" : "monthly";
    const typed = String(formData.get("amount") ?? "").trim();
    const amount = Math.round(Number(typed || formData.get(cycle === "annual" ? "annual_php" : "monthly_php")) * 100) / 100;
    const method = String(formData.get("method") ?? "");
    const text = (key: string, max: number) => String(formData.get(key) ?? "").trim().slice(0, max) || null;
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
      redirect(`/admin/studios/${studioId}?error=${encodeURIComponent("Enter the amount received in pesos.")}`);
    }
    action = {
      action: "record_payment",
      cycle,
      amount_php: amount,
      method,
      reference: text("reference", 80),
      note: text("note", 300),
      paid_on: text("paidOn", 10),
      email_receipt: formData.get("emailReceipt") === "on",
    };
  } else if (kind === "email_receipt") {
    action = { action: "email_receipt", payment_id: String(formData.get("paymentId") ?? "") };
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
