"use server";

import { revalidatePath } from "next/cache";

import { isUpgradeCode } from "@/lib/plans";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";
import { requestUpgrade, type RequestResult } from "@/lib/upgrades/clinic";

export async function requestUpgradeAction(code: string, quantity: number, note: string): Promise<RequestResult> {
  const ctx = await getStaffContext();
  if (!ctx) return { ok: false, message: "Please sign in again." };
  if (!isUpgradeCode(code)) return { ok: false, message: "Unknown add-on." };
  const trimmed = String(note ?? "").trim().slice(0, 500) || null;
  const result = await requestUpgrade(ctx, code, Math.trunc(Number(quantity)), trimmed, currentTime());
  revalidatePath("/app/settings/addons");
  return result;
}
