"use server";

import { revalidatePath } from "next/cache";

import { parseKeys, parseMethods } from "@/lib/payments/clinic-paymongo";
import { connectPayMongo, disconnectPayMongo, type Result } from "@/lib/payments/online";
import { getStaffContext } from "@/lib/staff/context";

/** Owner pastes the clinic's own PayMongo keys (035). The keys are never sent back to the browser. */
export async function connectPayMongoAction(form: FormData): Promise<Result> {
  const ctx = await getStaffContext();
  if (!ctx || ctx.role !== "owner") return { ok: false, message: "Only the clinic owner can connect PayMongo." };
  const parsed = parseKeys(form.get("publicKey"), form.get("secretKey"));
  if (!parsed.ok) return parsed;
  const result = await connectPayMongo(ctx, parsed.keys, parseMethods(form.getAll("methods")));
  revalidatePath("/app/settings/payments");
  return result;
}

export async function disconnectPayMongoAction(): Promise<Result> {
  const ctx = await getStaffContext();
  if (!ctx || ctx.role !== "owner") return { ok: false, message: "Only the clinic owner can disconnect PayMongo." };
  const result = await disconnectPayMongo(ctx);
  revalidatePath("/app/settings/payments");
  return result;
}
