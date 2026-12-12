"use server";

import { emailConfigured, sendEmail } from "@/lib/notify/email";
import { clientIp } from "@/lib/security/client-ip";
import { takeToken, type ThrottleRule } from "@/lib/security/throttle";
import { verifyTurnstile } from "@/lib/security/turnstile";

import { reportLead } from "@/lib/velty-core/intake";

import { DEMO_TURNSTILE_ACTION } from "./constants";
import { saveLead } from "./leads";
import { type DemoRequestErrors, demoRequestEmail, parseDemoRequest } from "./demo-request";

export type DemoRequestState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors: DemoRequestErrors }
  | { status: "sent"; delivered: boolean; clinic: string };

const MIN_FILL_MS = 3000;
const DEMO_REQUEST_RULE: ThrottleRule = { limit: 3, windowMs: 30 * 60_000 };

/**
 * "Book a demo" lead form on the sales page. Bot checks match the clinic
 * booking form. Every request is saved as a sales lead (/admin/leads; the
 * in-memory demo store without Supabase) and, when SALES_INBOX_EMAIL and the
 * Resend keys are set, also emailed to the sales inbox.
 */
export async function requestDemo(_prev: DemoRequestState, formData: FormData): Promise<DemoRequestState> {
  const startedAt = Number(formData.get("startedAt"));
  if (formData.get("website") || !Number.isFinite(startedAt) || Date.now() - startedAt < MIN_FILL_MS) {
    return { status: "error", message: "Something went wrong. Please try again in a moment.", fieldErrors: {} };
  }

  const parsed = parseDemoRequest(formData);
  if (!parsed.ok) return { status: "error", message: "Please check the highlighted fields.", fieldErrors: parsed.errors };

  const ip = await clientIp();
  if (!takeToken("demo-request", ip, DEMO_REQUEST_RULE, Date.now())) {
    return { status: "error", message: "Too many requests from this connection. Please try again later.", fieldErrors: {} };
  }
  const tokenValue = formData.get("cf-turnstile-response");
  const human = await verifyTurnstile(typeof tokenValue === "string" ? tokenValue : "", ip, DEMO_TURNSTILE_ACTION);
  if (!human.ok && human.reason !== "unavailable") {
    return { status: "error", message: "Please complete the security check and try again.", fieldErrors: {} };
  }

  const saved = await saveLead(parsed.value);
  if (!saved.ok && saved.reason === "too_many") {
    return {
      status: "error",
      message: "We already have your request. Our team will contact you soon.",
      fieldErrors: {},
    };
  }

  // Copy real (not demo-mode) leads to VELTY Admin. Best effort, never blocks the request.
  if (saved.ok && saved.stored === "database") await reportLead(parsed.value);

  // The lead is the record of truth; the email only alerts the sales inbox.
  const inbox = process.env.SALES_INBOX_EMAIL?.trim();
  let emailed = false;
  if (inbox && emailConfigured()) {
    const result = await sendEmail({ to: inbox, ...demoRequestEmail(parsed.value), replyTo: parsed.value.email || null });
    emailed = result.status === "sent";
  }

  if (!saved.ok && !emailed) {
    return {
      status: "error",
      message: "We couldn't send your request just now. Please try again in a few minutes.",
      fieldErrors: {},
    };
  }
  return { status: "sent", delivered: emailed || (saved.ok && saved.stored === "database"), clinic: parsed.value.clinic };
}
