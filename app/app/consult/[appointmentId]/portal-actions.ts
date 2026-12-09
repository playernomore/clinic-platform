"use server";

import { isUuid } from "@/lib/records/rules";
import { issuePortalLink, revokePortalLink, setPaid, setTeleconsult } from "@/lib/portal/staff";
import { getStaffContext } from "@/lib/staff/context";
import { currentTime } from "@/lib/time";

export type PortalActionState = { ok: boolean; message: string; url?: string };

const NOT_FOUND: PortalActionState = { ok: false, message: "That visit or patient is not in your clinic." };

export async function saveTeleconsultAction(input: {
  appointmentId: string;
  consultType: string;
  meetingUrl: string;
  holdDocuments: boolean;
}): Promise<PortalActionState> {
  const ctx = await getStaffContext();
  if (!ctx || !isUuid(input.appointmentId)) return NOT_FOUND;
  if (input.consultType !== "in_person" && input.consultType !== "teleconsult") {
    return { ok: false, message: "Choose in person or teleconsult." };
  }
  const result = await setTeleconsult(
    ctx,
    input.appointmentId,
    {
      consultType: input.consultType,
      meetingUrl: typeof input.meetingUrl === "string" ? input.meetingUrl.slice(0, 600) : null,
      holdDocuments: input.holdDocuments === true,
    },
    currentTime(),
  );
  return { ok: result.ok, message: result.message };
}

export async function setPaidAction(input: { appointmentId: string; paid: boolean }): Promise<PortalActionState> {
  const ctx = await getStaffContext();
  if (!ctx || !isUuid(input.appointmentId)) return NOT_FOUND;
  const result = await setPaid(ctx, input.appointmentId, input.paid === true, currentTime());
  return { ok: result.ok, message: result.message };
}

export async function issuePortalLinkAction(input: { patientId: string }): Promise<PortalActionState> {
  const ctx = await getStaffContext();
  if (!ctx || !isUuid(input.patientId)) return NOT_FOUND;
  const result = await issuePortalLink(ctx, input.patientId, currentTime());
  return result.ok ? { ok: true, message: result.message, url: result.value } : { ok: false, message: result.message };
}

export async function revokePortalLinkAction(input: { patientId: string }): Promise<PortalActionState> {
  const ctx = await getStaffContext();
  if (!ctx || !isUuid(input.patientId)) return NOT_FOUND;
  const result = await revokePortalLink(ctx, input.patientId, currentTime());
  return { ok: result.ok, message: result.message };
}
