import { useEffect, useState } from "react";

import { apiUrl } from "./api";

/** Must match MAX_STAFF_FILE_BYTES in server/staff-files.ts. */
export const MAX_STAFF_FILE_BYTES = 20 * 1024 * 1024;
export const STAFF_FILE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/heic,.heic,application/pdf,.docx,.xlsx,.pptx,.txt,.csv";

async function readError(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return body?.error && body.error !== "not_found" && body.error !== "forbidden" ? body.error : fallback;
}

/** Shares a file in a chat (with an optional caption) or, without a chat, in the Files area. */
export async function uploadStaffFile(token: string, file: File, channelId?: string | null, caption?: string): Promise<void> {
  if (file.size > MAX_STAFF_FILE_BYTES) throw new Error(`${file.name} is over 20 MB.`);
  const body = new FormData();
  body.append("file", file);
  if (channelId) body.append("channel_id", channelId);
  if (caption) body.append("caption", caption);
  const res = await fetch(apiUrl("/api/staff-files"), { method: "POST", headers: { authorization: `Bearer ${token}` }, body });
  if (!res.ok) throw new Error(await readError(res, "Couldn't share the file."));
}

export async function deleteStaffFile(token: string, id: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/staff-files?id=${encodeURIComponent(id)}`), {
    method: "DELETE",
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok && res.status !== 404) throw new Error(await readError(res, "Couldn't remove the file."));
}

// Files are private, so they're fetched with the staff token and shown from
// blob: URLs. Kept for the session so scrolling back doesn't refetch.
const blobUrls = new Map<string, Promise<string>>();

export function staffFileUrl(token: string, id: string): Promise<string> {
  let url = blobUrls.get(id);
  if (!url) {
    url = fetch(apiUrl(`/api/staff-files?id=${encodeURIComponent(id)}`), { headers: { authorization: `Bearer ${token}` } }).then(
      async (res) => {
        if (!res.ok) throw new Error("This file is no longer available.");
        return URL.createObjectURL(await res.blob());
      },
    );
    url.catch(() => blobUrls.delete(id));
    blobUrls.set(id, url);
  }
  return url;
}

/** Opens the file in a new tab (images, PDF) or saves it (everything else). */
export async function openStaffFile(token: string, id: string, fileName: string, download = false): Promise<void> {
  const url = await staffFileUrl(token, id);
  const a = document.createElement("a");
  a.href = url;
  if (download) a.download = fileName;
  else a.target = "_blank";
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function useStaffFileUrl(token: string, id: string | null): string | null {
  const [loaded, setLoaded] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    let active = true;
    if (id) staffFileUrl(token, id).then((url) => active && setLoaded({ id, url }), () => undefined);
    return () => {
      active = false;
    };
  }, [token, id]);
  return loaded && loaded.id === id ? loaded.url : null;
}
