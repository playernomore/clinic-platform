"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getPlatformAdmin } from "@/lib/admin/auth";
import { ERP_PLANS, isErpPlan, recordErpPayment, updateErpBusiness } from "@/lib/erp/data";

/**
 * Control Panel actions on a VELTY ERP business. The result comes back as
 * ?ok= / ?error= on the business page.
 */
export async function erpAction(companyId: string, formData: FormData): Promise<void> {
  const admin = await getPlatformAdmin();
  if (!admin) redirect("/admin/login?denied=1");
  const back = (kind: "ok" | "error", message: string): never => {
    revalidatePath("/admin/erp");
    redirect(`/admin/erp/${companyId}?${kind}=${encodeURIComponent(message)}`);
  };

  const kind = String(formData.get("action") ?? "");
  if (kind === "record_payment") {
    const cycle = formData.get("cycle") === "annual" ? "annual" : "monthly";
    const months = cycle === "annual" ? 12 : Number(formData.get("months") ?? 1);
    const plan = String(formData.get("plan") ?? "");
    const typed = String(formData.get("amount") ?? "").trim();
    const listPrice = isErpPlan(plan) ? (cycle === "annual" ? ERP_PLANS[plan].annualMonthlyPhp * 12 : ERP_PLANS[plan].monthlyPhp * months) : NaN;
    const amount = Math.round(Number(typed || listPrice) * 100) / 100;
    if (!Number.isInteger(months) || months < 1 || months > 12) back("error", "Months must be 1 to 12.");
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) back("error", "Enter the amount received in pesos.");
    const result = await recordErpPayment(admin, {
      id: companyId,
      amount,
      cycle,
      months,
      method: String(formData.get("method") ?? "").slice(0, 40),
      reference: String(formData.get("reference") ?? "").trim().slice(0, 80),
    });
    return result.ok ? back("ok", `Payment recorded: ${result.data.receipt}, paid until ${result.data.paidUntil}.`) : back("error", result.message);
  }
  if (kind === "extend_trial") {
    const days = Number(formData.get("days"));
    if (!Number.isInteger(days) || days < 1 || days > 30) back("error", "Extend by 1 to 30 days.");
    const result = await updateErpBusiness(admin, { id: companyId, extendTrialDays: days });
    return result.ok ? back("ok", `Trial extended by ${days} days.`) : back("error", result.message);
  }
  if (kind === "plan") {
    const plan = String(formData.get("plan") ?? "");
    if (!isErpPlan(plan)) back("error", "Pick a plan.");
    const result = await updateErpBusiness(admin, { id: companyId, plan: plan as keyof typeof ERP_PLANS });
    return result.ok ? back("ok", `Plan changed to ${ERP_PLANS[plan as keyof typeof ERP_PLANS].name}.`) : back("error", result.message);
  }
  if (kind === "suspend") {
    // Typed confirmation: the business's short name.
    if (String(formData.get("confirm") ?? "").trim().toLowerCase() !== String(formData.get("slug") ?? "")) {
      back("error", "Type the business's short name to make it read-only.");
    }
    const result = await updateErpBusiness(admin, { id: companyId, status: "suspended" });
    return result.ok ? back("ok", "The business is read-only now.") : back("error", result.message);
  }
  if (kind === "reactivate") {
    const result = await updateErpBusiness(admin, { id: companyId, status: "active" });
    return result.ok ? back("ok", "The business is active again (no end date until a payment is recorded).") : back("error", result.message);
  }
  back("error", "Unknown action.");
}
