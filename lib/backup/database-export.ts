import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Nightly database backup to Cloudflare R2 (bucket "velty-backups", binding
 * BACKUPS). Every table in the public schema is read through Supabase's REST
 * API with the service-role key and written as gzipped JSON:
 *
 *   <product>/<YYYY-MM-DD>/<table>.json.gz   rows, as an array of objects
 *   <product>/<YYYY-MM-DD>/manifest.json     tables, row counts, sizes, timings
 *   <product>/latest.json                    the newest manifest (Health page)
 *
 * Days older than KEEP_DAYS are deleted. This is a second copy next to
 * Supabase's own daily backups (Pro plan, 7 days): it lives on Cloudflare, is
 * kept 30 days, and can be read without Supabase. It holds table rows only:
 * the schema is in supabase/migrations, sign-in accounts (auth.users) and
 * Storage files stay in Supabase's backups.
 *
 * The same file lives in clinic-platform and velty-studio: keep them identical,
 * except that this copy also backs up the Business Management App's database
 * ("erp", ERP_SUPABASE_URL / ERP_SUPABASE_SERVICE_ROLE_KEY), which has no
 * server of its own.
 * Needs the backup_tables() function (clinic-platform 025, velty-studio 021,
 * velty-ims 0102).
 */

export type BackupProduct = "care" | "studio" | "erp";

export type BackupManifest = {
  product: BackupProduct;
  date: string;
  started_at: string;
  finished_at: string;
  ok: boolean;
  error?: string;
  tables: { name: string; rows: number; bytes: number }[];
  total_rows: number;
  total_bytes: number;
};

type R2Object = { key: string };
type R2Bucket = {
  put(key: string, value: ArrayBuffer | string, options?: { httpMetadata?: { contentType?: string; contentEncoding?: string } }): Promise<unknown>;
  get(key: string): Promise<{ text(): Promise<string> } | null>;
  list(options: { prefix?: string; delimiter?: string; cursor?: string; limit?: number }): Promise<{
    objects: R2Object[];
    delimitedPrefixes: string[];
    truncated: boolean;
    cursor?: string;
  }>;
  delete(keys: string | string[]): Promise<void>;
};

export const KEEP_DAYS = 30;
const PAGE = 1000;
const MAX_ROWS_PER_TABLE = 500_000;

/** The R2 binding, or null where it is not configured (local dev, demo Workers). */
export async function backupBucket(): Promise<R2Bucket | null> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return (env as unknown as { BACKUPS?: R2Bucket }).BACKUPS ?? null;
  } catch {
    return null;
  }
}

function supabaseConfig(product: BackupProduct): { url: string; key: string } | null {
  const erp = product === "erp";
  // The ERP falls back to the retired Inventory project's settings (lib/erp/client.ts).
  const erpUrl = process.env.ERP_SUPABASE_URL?.trim() || process.env.INVENTORY_SUPABASE_URL?.trim();
  const erpKey = process.env.ERP_SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.INVENTORY_SUPABASE_SERVICE_ROLE_KEY?.trim();
  const url = (erp ? erpUrl : process.env.NEXT_PUBLIC_SUPABASE_URL)?.trim().replace(/\/+$/, "");
  const key = (erp ? erpKey : process.env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  return url && key ? { url, key } : null;
}

function headers(key: string): Record<string, string> {
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
}

async function gzip(text: string): Promise<ArrayBuffer> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

async function listTables(cfg: { url: string; key: string }): Promise<{ table_name: string; key_columns: string[] | null }[]> {
  const res = await fetch(`${cfg.url}/rest/v1/rpc/backup_tables`, {
    method: "POST",
    headers: headers(cfg.key),
    body: "{}",
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`backup_tables() failed (HTTP ${res.status}): run the latest database migration`);
  return (await res.json()) as { table_name: string; key_columns: string[] | null }[];
}

async function exportTable(
  cfg: { url: string; key: string },
  table: string,
  keyColumns: string[] | null,
): Promise<unknown[]> {
  const rows: unknown[] = [];
  const order = keyColumns?.length ? `&order=${keyColumns.map((c) => `${encodeURIComponent(c)}.asc`).join(",")}` : "";
  for (let offset = 0; offset < MAX_ROWS_PER_TABLE; offset += PAGE) {
    const res = await fetch(
      `${cfg.url}/rest/v1/${encodeURIComponent(table)}?select=*${order}&limit=${PAGE}&offset=${offset}`,
      { headers: headers(cfg.key), cache: "no-store", signal: AbortSignal.timeout(30_000) },
    );
    if (!res.ok) throw new Error(`${table}: HTTP ${res.status}`);
    const page = (await res.json()) as unknown[];
    rows.push(...page);
    if (page.length < PAGE) break;
    // Without a primary key the order is not stable across pages: stop after one.
    if (!order) break;
  }
  return rows;
}

function manilaDate(now: Date): string {
  return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

/** Deletes <product>/<date>/ folders older than KEEP_DAYS. */
async function prune(bucket: R2Bucket, product: BackupProduct, now: Date): Promise<number> {
  const cutoff = manilaDate(new Date(now.getTime() - KEEP_DAYS * 86_400_000));
  const listing = await bucket.list({ prefix: `${product}/`, delimiter: "/" });
  const old = listing.delimitedPrefixes
    .map((prefix) => prefix.slice(product.length + 1, -1))
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && date < cutoff);
  for (const date of old) {
    let cursor: string | undefined;
    do {
      const page = await bucket.list({ prefix: `${product}/${date}/`, cursor, limit: 1000 });
      if (page.objects.length) await bucket.delete(page.objects.map((o) => o.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  return old.length;
}

export type BackupRun =
  | { status: "skipped"; reason: "no_bucket" | "no_database" }
  | { status: "done"; manifest: BackupManifest; pruned: number };

export async function runDatabaseBackup(product: BackupProduct, now = new Date()): Promise<BackupRun> {
  const bucket = await backupBucket();
  if (!bucket) return { status: "skipped", reason: "no_bucket" };
  const cfg = supabaseConfig(product);
  if (!cfg) return { status: "skipped", reason: "no_database" };

  const date = manilaDate(now);
  const manifest: BackupManifest = {
    product,
    date,
    started_at: now.toISOString(),
    finished_at: now.toISOString(),
    ok: true,
    tables: [],
    total_rows: 0,
    total_bytes: 0,
  };

  try {
    for (const { table_name, key_columns } of await listTables(cfg)) {
      const rows = await exportTable(cfg, table_name, key_columns);
      const body = await gzip(JSON.stringify(rows));
      await bucket.put(`${product}/${date}/${table_name}.json.gz`, body, {
        httpMetadata: { contentType: "application/json", contentEncoding: "gzip" },
      });
      manifest.tables.push({ name: table_name, rows: rows.length, bytes: body.byteLength });
      manifest.total_rows += rows.length;
      manifest.total_bytes += body.byteLength;
    }
  } catch (error) {
    manifest.ok = false;
    manifest.error = error instanceof Error ? error.message.slice(0, 300) : "unknown error";
  }
  manifest.finished_at = new Date().toISOString();

  const json = JSON.stringify(manifest, null, 2);
  await bucket.put(`${product}/${date}/manifest.json`, json, { httpMetadata: { contentType: "application/json" } });
  await bucket.put(`${product}/latest.json`, json, { httpMetadata: { contentType: "application/json" } });
  const pruned = manifest.ok ? await prune(bucket, product, now).catch(() => 0) : 0;
  return { status: "done", manifest, pruned };
}

/** The newest manifest for a product, or null (no bucket, or never run). */
export async function readLatestBackup(product: BackupProduct): Promise<BackupManifest | null> {
  const bucket = await backupBucket();
  if (!bucket) return null;
  try {
    const object = await bucket.get(`${product}/latest.json`);
    return object ? (JSON.parse(await object.text()) as BackupManifest) : null;
  } catch {
    return null;
  }
}
