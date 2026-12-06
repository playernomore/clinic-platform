import "server-only";

import { createClient } from "@/lib/supabase/server";

/**
 * Real exports are too big to send back from a Vercel function (about
 * 4.5 MB response cap), so the ZIP goes to the private patient-exports
 * bucket and the browser follows a 15-minute signed link. Exports are kept
 * for 24 hours at most and never count against the clinic's quota.
 */
export const EXPORTS_BUCKET = "patient-exports";
export const EXPORT_TTL_MS = 24 * 60 * 60 * 1000;
export const EXPORT_LINK_SECONDS = 900;

export async function storeExport(
  clinicId: string,
  bytes: Uint8Array,
  downloadName: string,
  now: Date,
): Promise<string | null> {
  const supabase = await createClient();
  if (!supabase) return null;
  const bucket = supabase.storage.from(EXPORTS_BUCKET);

  // Housekeeping: drop this clinic's exports older than a day.
  const { data: old } = await bucket.list(clinicId, { limit: 100, sortBy: { column: "created_at", order: "asc" } });
  const stale = (old ?? [])
    .filter((item) => item.created_at && now.getTime() - new Date(item.created_at).getTime() > EXPORT_TTL_MS)
    .map((item) => `${clinicId}/${item.name}`);
  if (stale.length) await bucket.remove(stale);

  const path = `${clinicId}/${crypto.randomUUID()}.zip`;
  const { error } = await bucket.upload(path, bytes, { contentType: "application/zip", upsert: false });
  if (error) {
    console.error("export upload failed:", error.message);
    return null;
  }
  const { data, error: signError } = await bucket.createSignedUrl(path, EXPORT_LINK_SECONDS, { download: downloadName });
  if (signError || !data) return null;
  return data.signedUrl;
}
