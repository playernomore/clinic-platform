"use server";

import { revalidatePath } from "next/cache";

import { getPlatformAdmin } from "@/lib/admin/auth";
import { checkQuote, type QuoteInput } from "@/lib/admin/quote-rules";
import { createInvoice, payInvoice, updateInvoice, type InvoiceAction } from "@/lib/admin/quotes";
import { currentTime } from "@/lib/time";

const NOT_ADMIN = "Only VELTY Care platform admins can manage quotes and invoices.";

export async function createQuoteAction(
  input: QuoteInput,
): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const admin = await getPlatformAdmin();
  if (!admin) return { ok: false, message: NOT_ADMIN };
  const checked = checkQuote({
    kind: input?.kind,
    clinicId: typeof input?.clinicId === "string" ? input.clinicId : null,
    leadId: typeof input?.leadId === "string" ? input.leadId : null,
    billTo: String(input?.billTo ?? ""),
    notes: String(input?.notes ?? ""),
    lines: Array.isArray(input?.lines)
      ? input.lines.slice(0, 40).map((line) => ({
          code: String(line?.code ?? ""),
          description: String(line?.description ?? ""),
          quantity: String(line?.quantity ?? ""),
          unitPrice: String(line?.unitPrice ?? ""),
        }))
      : [],
  });
  if (!checked.ok) return { ok: false, message: checked.error };
  const result = await createInvoice(admin, checked.value, currentTime());
  if (!result.ok) return result;
  revalidatePath("/admin/quotes");
  return { ok: true, id: result.id };
}

export async function invoiceAction(
  id: string,
  action: InvoiceAction | "pay",
  reference: string | null = null,
): Promise<{ ok: boolean; message: string }> {
  const admin = await getPlatformAdmin();
  if (!admin) return { ok: false, message: NOT_ADMIN };
  if (!["send", "void", "convert", "pay"].includes(action)) return { ok: false, message: "Unknown action." };
  const now = currentTime();
  const result =
    action === "pay"
      ? await payInvoice(admin, id, reference ? String(reference).slice(0, 120) : null, now)
      : await updateInvoice(admin, id, action, now);
  revalidatePath(`/admin/quotes/${id}`);
  revalidatePath("/admin/quotes");
  return result;
}
