"use server";

import { revalidatePath } from "next/cache";

import type { SupportFormState } from "@/components/support/support-forms";
import { getPlatformAdmin } from "@/lib/admin/auth";
import { isSupportStatus, parseBody } from "@/lib/support/rules";
import { addStaffReply, getThread, setTicketStatus } from "@/lib/support/store";
import { currentTime } from "@/lib/time";

const NOT_ADMIN = "Only VELTY team members can answer tickets.";

function error(message: string): SupportFormState {
  return { status: "error", message, at: Date.now() };
}

function refresh(id: string) {
  revalidatePath("/admin/support");
  revalidatePath(`/admin/support/${id}`);
}

export async function staffReplyAction(_prev: SupportFormState, form: FormData): Promise<SupportFormState> {
  const admin = await getPlatformAdmin();
  if (!admin) return error(NOT_ADMIN);
  const id = String(form.get("ticketId") ?? "");
  const thread = await getThread(admin.mode, id);
  if (!thread) return error("Ticket not found.");
  const body = parseBody(form.get("body"));
  if (!body.ok) return error(body.error);
  const close = form.get("close") === "1";
  const result = await addStaffReply(
    admin.mode,
    thread,
    { name: "VELTY Support", email: admin.email ?? null },
    body.value,
    close,
    currentTime(),
  );
  if (!result.ok) return error(result.message);
  refresh(id);
  return {
    status: "ok",
    message: close ? "Reply sent and ticket closed." : `Reply sent to ${thread.ticket.requester_email}.`,
    at: Date.now(),
  };
}

export async function setTicketStatusAction(form: FormData): Promise<void> {
  const admin = await getPlatformAdmin();
  if (!admin) return;
  const id = String(form.get("ticketId") ?? "");
  const status = form.get("status");
  if (!isSupportStatus(status)) return;
  const thread = await getThread(admin.mode, id);
  if (!thread) return;
  await setTicketStatus(admin.mode, thread, status, currentTime());
  refresh(id);
}
