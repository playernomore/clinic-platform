import "server-only";

import type { SendResult } from "./sms";

/**
 * Email via Resend (resend.com). Env: RESEND_API_KEY and BOOKING_EMAIL_FROM,
 * e.g. "VELTY Care <bookings@yourapp.ph>" on a domain verified in Resend.
 */

const RESEND_URL = "https://api.resend.com/emails";

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY && !!process.env.BOOKING_EMAIL_FROM;
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
  /** Defaults to BOOKING_EMAIL_FROM. Billing emails pass BILLING_EMAIL_FROM. */
  from?: string | null;
}): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = input.from || process.env.BOOKING_EMAIL_FROM;
  if (!apiKey || !from) return { status: "failed", errorCode: "not_configured" };

  try {
    const response = await fetch(RESEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return { status: "failed", errorCode: `http_${response.status}` };
    const data = (await response.json().catch(() => null)) as { id?: string } | null;
    return { status: "sent", providerMessageId: data?.id ?? null };
  } catch (error) {
    return { status: "failed", errorCode: error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "network" };
  }
}
