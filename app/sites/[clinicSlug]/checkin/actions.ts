"use server";

import { normalizeMobile, normalizeName, queueBoard, selfCheckIn } from "@/lib/checkin/checkin";
import { branchPrefixes, ticketLabel } from "@/lib/queue/rules";
import { clientIp } from "@/lib/security/client-ip";
import { CHECKIN_RULE, SLOT_LOOKUP_RULE, takeToken } from "@/lib/security/throttle";
import { verifyTurnstile } from "@/lib/security/turnstile";
import { getSiteClinic } from "@/lib/site";
import { isValidSlug } from "@/lib/tenant";
import { currentTime } from "@/lib/time";

export type CheckInTicket = {
  kind: "checked_in" | "already_in" | "walk_in";
  ticket: string;
  queueNumber: number | null;
  branch: string | null;
  doctor: string | null;
  ahead: number;
  inConsult: boolean;
};

export type CheckInState =
  | { status: "idle" }
  | { status: "ticket"; ticket: CheckInTicket }
  | { status: "not_found"; canWalkIn: boolean; message: string }
  | { status: "error"; message: string };

const MIN_FILL_MS = 2000;

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function checkInAction(_prev: CheckInState, formData: FormData): Promise<CheckInState> {
  const slug = field(formData, "slug");
  const site = isValidSlug(slug) ? await getSiteClinic(slug) : null;
  if (!site || site.clinic.status !== "active") return { status: "error", message: "This clinic is not available." };
  const now = currentTime();

  const startedAt = Number(field(formData, "startedAt"));
  if (field(formData, "website") || !Number.isFinite(startedAt) || now.getTime() - startedAt < MIN_FILL_MS) {
    return { status: "error", message: "We couldn't verify this request. Please wait a moment and try again." };
  }
  const fullName = normalizeName(field(formData, "fullName"));
  const mobile = normalizeMobile(field(formData, "mobile"));
  const walkIn = field(formData, "walkIn") === "1";
  if (fullName.length < 2 || fullName.length > 120) return { status: "error", message: "Enter your full name as you booked it." };
  if (!mobile) return { status: "error", message: "Enter a mobile number like 0917 123 4567." };
  if (walkIn && formData.get("consent") !== "on") {
    return { status: "error", message: "Please agree to the privacy notice so the clinic can open your record." };
  }

  const ip = await clientIp();
  if (!takeToken("checkin", ip, CHECKIN_RULE, now.getTime())) {
    return { status: "error", message: "Too many tries from this connection. Please ask the front desk to check you in." };
  }
  const human = await verifyTurnstile(field(formData, "cf-turnstile-response"), ip, "checkin");
  if (!human.ok && human.reason !== "unavailable") {
    return { status: "error", message: "Please complete the security check and try again." };
  }

  const branchNames = site.theme.branches.map((branch) => branch.name);
  const branchInput = field(formData, "branch");
  const branch = branchNames.includes(branchInput) ? branchInput : branchNames.length === 1 ? branchNames[0] : null;
  const result = await selfCheckIn(
    { clinicId: site.clinic.id, fullName, mobile, branch, walkIn, selfWalkIns: site.theme.selfWalkIns, branchNames },
    now,
  );
  if (!result.ok) {
    switch (result.error) {
      case "not_found":
        return {
          status: "not_found",
          canWalkIn: site.theme.selfWalkIns,
          message: "We couldn't find a visit for you today with that name and mobile number.",
        };
      case "walk_ins_off":
        return { status: "error", message: "Please go to the front desk to register as a walk-in." };
      case "walk_in_limit":
        return { status: "error", message: "You're already in today's queue. Please see the front desk if you need help." };
      case "invalid_input":
        return { status: "error", message: "Check your name and mobile number." };
      default:
        return { status: "error", message: "Check-in is not available right now. Please go to the front desk." };
    }
  }
  const prefixes = branchPrefixes(branchNames);
  return {
    status: "ticket",
    ticket: {
      kind: result.result,
      ticket: ticketLabel(result.queueNumber, result.branch ? prefixes[result.branch] : null),
      queueNumber: result.queueNumber,
      branch: branchNames.length > 1 ? result.branch : null,
      doctor: result.doctor,
      ahead: result.ahead,
      inConsult: result.status === "in_consult",
    },
  };
}

/** Live ticket: the number being served and how many are waiting. Numbers only. */
export async function queueBoardAction(input: { slug: string; branch: string | null }) {
  const site = isValidSlug(input.slug) ? await getSiteClinic(input.slug) : null;
  if (!site) return null;
  const now = currentTime();
  if (!takeToken("checkin-board", await clientIp(), SLOT_LOOKUP_RULE, now.getTime())) return null;
  const names = site.theme.branches.map((b) => b.name);
  const branch = input.branch && names.includes(input.branch) ? input.branch : names.length === 1 ? names[0] : null;
  const board = await queueBoard(site.clinic.id, branch, now);
  if (!board) return null;
  const prefixes = branchPrefixes(names);
  return {
    nowServing: board.nowServing == null ? null : ticketLabel(board.nowServing, branch ? prefixes[branch] : null),
    waiting: board.waiting,
  };
}
