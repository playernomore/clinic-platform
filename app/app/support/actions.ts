"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { SupportFormState } from "@/components/support/support-forms";
import { careSupportCaller } from "@/lib/support/care-staff";
import { isSupportCategory, parseBody, parseSubject } from "@/lib/support/rules";
import { addCustomerMessage, createTicket, getTenantThread } from "@/lib/support/customer";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

function error(message: string): SupportFormState {
  return { status: "error", message, at: Date.now() };
}

async function caller() {
  const ctx = await getStaffContext();
  return ctx ? careSupportCaller(ctx) : null;
}

export async function createSupportTicketAction(_prev: SupportFormState, form: FormData): Promise<SupportFormState> {
  const who = await caller();
  if (!who) return error("Sign in again to contact support.");
  const subject = parseSubject(form.get("subject"));
  if (!subject.ok) return error(subject.error);
  const body = parseBody(form.get("body"));
  if (!body.ok) return error(body.error);
  const category = form.get("category");

  const result = await createTicket(
    who.mode,
    {
      tenant: who.tenant,
      requester: who.requester,
      subject: subject.value,
      category: isSupportCategory(category) ? category : "question",
      body: body.value,
    },
    currentTime(),
  );
  if (!result.ok) return error(result.message);
  revalidatePath("/app/support");
  redirect(`/app/support/${result.data.id}?sent=1`);
}

export async function replySupportTicketAction(_prev: SupportFormState, form: FormData): Promise<SupportFormState> {
  const who = await caller();
  if (!who) return error("Sign in again to reply.");
  const id = String(form.get("ticketId") ?? "");
  const thread = await getTenantThread(who.mode, who.tenant, who.requester, id, who.onlyOwnTickets);
  if (!thread) return error("Ticket not found.");
  const body = parseBody(form.get("body"));
  if (!body.ok) return error(body.error);
  const result = await addCustomerMessage(
    who.mode,
    who.tenant,
    who.requester,
    thread,
    who.onlyOwnTickets,
    body.value,
    currentTime(),
  );
  if (!result.ok) return error(result.message);
  revalidatePath(`/app/support/${id}`);
  revalidatePath("/app/support");
  return { status: "ok", message: "Sent. We will reply by email and here.", at: Date.now() };
}
