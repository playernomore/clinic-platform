"use server";

import { redirect } from "next/navigation";

import { getStaffContext } from "@/lib/staff/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { startSubscriptionCheckout } from "@/lib/subscription/data";
import { isBillingCycle } from "@/lib/subscription/rules";

export type PayState = { message?: string };

/** Owner only: makes a PayMongo Checkout Session for the clinic's package and sends the browser there. */
export async function payAction(_prev: PayState, form: FormData): Promise<PayState> {
  const ctx = await getStaffContext();
  if (!ctx) return { message: "Please sign in again." };
  if (ctx.role !== "owner") return { message: "Only the clinic owner can pay the subscription." };
  if (ctx.mode === "demo") return { message: "This is the demo: payments are switched off here." };
  const cycle = form.get("cycle");
  if (!isBillingCycle(cycle)) return { message: "Choose monthly or yearly." };
  const { data } = await createAdminClient().auth.admin.getUserById(ctx.userId);
  const result = await startSubscriptionCheckout(ctx.clinic.id, cycle, data.user?.email ?? null);
  if (!result.ok) return { message: result.message };
  redirect(result.url);
}
