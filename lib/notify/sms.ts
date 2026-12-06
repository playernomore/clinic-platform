import "server-only";

/**
 * SMS via Semaphore (semaphore.co), a Philippine SMS gateway.
 * Env: SEMAPHORE_API_KEY (required to send), SEMAPHORE_SENDER_NAME (optional,
 * must be a sender name approved on the Semaphore account).
 */

const SEMAPHORE_URL = "https://api.semaphore.co/api/v4/messages";

export type SendResult =
  | { status: "sent"; providerMessageId: string | null }
  | { status: "failed"; errorCode: string };

export function smsConfigured(): boolean {
  return !!process.env.SEMAPHORE_API_KEY;
}

/** `mobile` is the normalised 09XXXXXXXXX form. */
export async function sendSms(mobile: string, message: string): Promise<SendResult> {
  const apiKey = process.env.SEMAPHORE_API_KEY;
  if (!apiKey) return { status: "failed", errorCode: "not_configured" };

  const body = new URLSearchParams({ apikey: apiKey, number: mobile, message });
  const sender = process.env.SEMAPHORE_SENDER_NAME?.trim();
  if (sender) body.set("sendername", sender);

  try {
    const response = await fetch(SEMAPHORE_URL, { method: "POST", body, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return { status: "failed", errorCode: `http_${response.status}` };
    const data: unknown = await response.json().catch(() => null);
    const first = Array.isArray(data) ? (data[0] as { message_id?: number | string; status?: string }) : null;
    if (!first?.message_id) return { status: "failed", errorCode: "rejected" };
    if (typeof first.status === "string" && /fail|refund/i.test(first.status)) {
      return { status: "failed", errorCode: "rejected" };
    }
    return { status: "sent", providerMessageId: String(first.message_id) };
  } catch (error) {
    return { status: "failed", errorCode: error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "network" };
  }
}
