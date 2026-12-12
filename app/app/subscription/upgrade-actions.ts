"use server";

import { redirect } from "next/navigation";

import { PLANS, nextPlan } from "@/lib/plans";
import { getPriceList } from "@/lib/prices";
import { careSupportCaller } from "@/lib/support/care-staff";
import { createTicket } from "@/lib/support/customer";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

export type UpgradeRequestState = { status: "idle" | "error"; message?: string };

/**
 * The owner asks to move up one plan. It opens a Billing support ticket, so the
 * request lands in the Control Panel inbox (and support@ by email); the VELTY
 * team changes the plan there and the next bill uses the new price.
 */
export async function requestPlanUpgradeAction(_prev: UpgradeRequestState, form: FormData): Promise<UpgradeRequestState> {
  const ctx = await getStaffContext();
  if (!ctx || ctx.role !== "owner") return { status: "error", message: "Only the clinic owner can change the plan." };
  const target = nextPlan(ctx.clinic.plan_tier);
  if (!target || form.get("tier") !== target.tier) return { status: "error", message: "You're already on our biggest plan." };
  const who = await careSupportCaller(ctx);
  if (!who) return { status: "error", message: "Sign in again to send the request." };

  const current = PLANS[ctx.clinic.plan_tier];
  const price = (await getPriceList()).care[target.tier].monthly;
  const note = String(form.get("note") ?? "").trim().slice(0, 1000);
  const result = await createTicket(
    who.mode,
    {
      tenant: who.tenant,
      requester: who.requester,
      subject: `Upgrade request: ${current.name} to ${target.name} plan`,
      category: "billing",
      body: [
        `Please move ${ctx.clinic.name} from the ${current.name} plan to the ${target.name} plan (₱${price.toLocaleString("en-PH")}/month).`,
        note ? `\nNote from the owner: ${note}` : "",
      ].join(""),
    },
    currentTime(),
  );
  if (!result.ok) return { status: "error", message: result.message };
  redirect(`/app/support/${result.data.id}?sent=1`);
}
