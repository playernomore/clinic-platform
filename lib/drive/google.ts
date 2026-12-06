import "server-only";

import { hasTokenKey } from "./crypto";

/**
 * Minimal Google OAuth + Drive v3 REST client (plain fetch, no googleapis
 * package). Scope is drive.file only: the app can see and change only the
 * files and folders it created, never the rest of the clinic's Drive.
 */

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const ROOT_FOLDER_NAME = "Clinic Records Backup";
export const DRIVE_STATE_COOKIE = "drive_oauth_state";
const FOLDER_MIME = "application/vnd.google-apps.folder";

export class DriveAuthError extends Error {}
export class DriveError extends Error {}

export function googleConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri || !hasTokenKey() || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return { clientId, clientSecret, redirectUri };
}

export function authUrl(state: string): string | null {
  const config = googleConfig();
  if (!config) return null;
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: `openid email ${DRIVE_SCOPE}`,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

type TokenResponse = { access_token: string; refresh_token?: string; id_token?: string; scope?: string };

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
    cache: "no-store",
  });
  const json = (await response.json().catch(() => ({}))) as TokenResponse & { error?: string };
  if (!response.ok || !json.access_token) {
    if (json.error === "invalid_grant") throw new DriveAuthError("invalid_grant");
    throw new DriveError(`token_${json.error ?? response.status}`);
  }
  return json;
}

export async function exchangeCode(code: string) {
  const config = googleConfig();
  if (!config) throw new DriveError("not_configured");
  const tokens = await tokenRequest({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    grant_type: "authorization_code",
  });
  if (!tokens.refresh_token) throw new DriveError("no_refresh_token");
  if (!tokens.scope?.split(" ").includes(DRIVE_SCOPE)) throw new DriveError("scope_not_granted");
  // The id_token came straight from Google over TLS, so its payload can be read as is.
  let email: string | null = null;
  try {
    const payload = JSON.parse(Buffer.from(tokens.id_token?.split(".")[1] ?? "", "base64url").toString("utf8"));
    email = typeof payload.email === "string" ? payload.email : null;
  } catch {
    email = null;
  }
  return { accessToken: tokens.access_token, refreshToken: tokens.refresh_token, email };
}

export async function accessTokenFor(refreshToken: string): Promise<string> {
  const config = googleConfig();
  if (!config) throw new DriveError("not_configured");
  const tokens = await tokenRequest({
    refresh_token: refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: "refresh_token",
  });
  return tokens.access_token;
}

export async function revokeToken(token: string): Promise<void> {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST" }).catch(
    () => undefined,
  );
}

async function driveFetch(accessToken: string, url: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    headers: { authorization: `Bearer ${accessToken}`, ...(init.headers ?? {}) },
    cache: "no-store",
  });
  if (response.status === 401) throw new DriveAuthError("unauthorized");
  return response;
}

export async function createFolder(accessToken: string, name: string, parentId?: string): Promise<string> {
  const response = await driveFetch(accessToken, "https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parentId ? { parents: [parentId] } : {}) }),
  });
  const json = (await response.json().catch(() => ({}))) as { id?: string };
  if (!response.ok || !json.id) throw new DriveError(`create_folder_${response.status}`);
  return json.id;
}

/** Is a folder we created still there (not trashed or deleted by the clinic)? */
export async function folderExists(accessToken: string, folderId: string): Promise<boolean> {
  const response = await driveFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,trashed`,
  );
  if (response.status === 404) return false;
  const json = (await response.json().catch(() => ({}))) as { trashed?: boolean };
  return response.ok && !json.trashed;
}

/** Resumable upload: works the same for a 2 KB note and a 100 MB scan. */
export async function uploadFile(
  accessToken: string,
  file: { name: string; mimeType: string; parentId: string; bytes: Uint8Array; description?: string },
): Promise<string> {
  const start = await driveFetch(
    accessToken,
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id",
    {
      method: "POST",
      headers: {
        "content-type": "application/json; charset=UTF-8",
        "x-upload-content-type": file.mimeType,
        "x-upload-content-length": String(file.bytes.byteLength),
      },
      body: JSON.stringify({ name: file.name, parents: [file.parentId], description: file.description }),
    },
  );
  const location = start.headers.get("location");
  if (!start.ok || !location) throw new DriveError(`upload_start_${start.status}`);

  const put = await driveFetch(accessToken, location, {
    method: "PUT",
    headers: { "content-type": file.mimeType },
    body: new Blob([file.bytes as BlobPart], { type: file.mimeType }),
  });
  const json = (await put.json().catch(() => ({}))) as { id?: string };
  if (!put.ok || !json.id) throw new DriveError(`upload_${put.status}`);
  return json.id;
}
