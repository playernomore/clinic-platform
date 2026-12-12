import "server-only";

/**
 * Cloudflare RealtimeKit (035): one private room per video visit, recording
 * off, closed when the call ends. Nothing passes through VELTY Care's servers
 * except the join tokens. Worker secrets, set by the VELTY team:
 *   REALTIMEKIT_ACCOUNT_ID    Cloudflare account id
 *   REALTIMEKIT_APP_ID        the RealtimeKit app (Cloudflare dashboard > Realtime > RealtimeKit)
 *   REALTIMEKIT_API_TOKEN     API token with Realtime Admin permission
 *   REALTIMEKIT_HOST_PRESET   optional; default "group_call_host" (the doctor)
 *   REALTIMEKIT_GUEST_PRESET  optional; default "group_call_participant" (the patient)
 * Both presets must have recording switched off in the dashboard.
 * Docs: https://developers.cloudflare.com/realtime/realtimekit/
 */

const API = "https://api.cloudflare.com/client/v4/accounts";

type Env = { accountId: string; appId: string; token: string; hostPreset: string; guestPreset: string };

function env(): Env | null {
  const accountId = process.env.REALTIMEKIT_ACCOUNT_ID ?? "";
  const appId = process.env.REALTIMEKIT_APP_ID ?? "";
  const token = process.env.REALTIMEKIT_API_TOKEN ?? "";
  if (!/^[0-9a-f]{32}$/i.test(accountId) || !/^[\w-]{8,64}$/.test(appId) || token.length < 20) return null;
  return {
    accountId,
    appId,
    token,
    hostPreset: process.env.REALTIMEKIT_HOST_PRESET || "group_call_host",
    guestPreset: process.env.REALTIMEKIT_GUEST_PRESET || "group_call_participant",
  };
}

export function realtimeKitConfigured(): boolean {
  return env() !== null;
}

export class VideoProviderError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  const e = env();
  if (!e) throw new VideoProviderError(0, "not_configured");
  const response = await fetch(`${API}/${e.accountId}/realtime/kit/${e.appId}${path}`, {
    method,
    headers: { authorization: `Bearer ${e.token}`, "content-type": "application/json", accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) throw new VideoProviderError(response.status, `realtimekit_${response.status}`);
  // Responses come as { success, data } (and Cloudflare's { result } on some routes).
  return ((json?.data ?? json?.result ?? json) as T) ?? ({} as T);
}

/** A new private room. Its title carries no patient data. */
export async function createMeeting(title: string): Promise<string> {
  const data = await call<{ id?: string }>("POST", "/meetings", {
    title: title.slice(0, 80),
    record_on_start: false,
    persist_chat: false,
  });
  if (!data.id) throw new VideoProviderError(0, "no_meeting_id");
  return data.id;
}

/**
 * A one-person join token. role "host" = the doctor, "guest" = the patient.
 * customId ties the participant to our record without sending names twice.
 */
export async function addParticipant(
  meetingId: string,
  input: { name: string; role: "host" | "guest"; customId: string },
): Promise<string> {
  const e = env();
  if (!e) throw new VideoProviderError(0, "not_configured");
  const data = await call<{ token?: string; authToken?: string; auth_token?: string }>(
    "POST",
    `/meetings/${encodeURIComponent(meetingId)}/participants`,
    {
      name: input.name.slice(0, 80),
      preset_name: input.role === "host" ? e.hostPreset : e.guestPreset,
      custom_participant_id: input.customId,
    },
  );
  const token = data.token ?? data.authToken ?? data.auth_token;
  if (!token) throw new VideoProviderError(0, "no_token");
  return token;
}

/** Closes the room so old links stop working. Best effort. */
export async function closeMeeting(meetingId: string): Promise<void> {
  try {
    await call("PATCH", `/meetings/${encodeURIComponent(meetingId)}`, { status: "INACTIVE" });
  } catch (error) {
    console.error("realtimekit close failed:", error instanceof Error ? error.message : "unknown");
  }
}
