/**
 * Minimal Cloudflare Pages Functions types, declared here instead of pulling in
 * @cloudflare/workers-types globals (this folder sits inside a repo whose root
 * TypeScript config also type-checks it).
 */
export type R2ObjectBodyLike = {
  body: ReadableStream;
  size: number;
  httpMetadata?: { contentType?: string };
};

export type R2BucketLike = {
  put(
    key: string,
    value: ArrayBuffer | ReadableStream | string,
    options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> },
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  head(key: string): Promise<{ size: number } | null>;
  delete(key: string): Promise<void>;
};

export type Env = {
  VELTY_BUCKET: R2BucketLike;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  /** The R2 bucket's name (velty-hotel-vault), recorded with payment proofs for VELTY Admin. */
  R2_BUCKET_NAME?: string;
  /** Shared with cron-worker/ to authorise POST /api/cron/ical-sync. */
  CRON_SECRET?: string;
  /** Cloudflare Turnstile for the public booking form. */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
};

export type PagesContext<P extends string = never> = {
  request: Request;
  env: Env;
  params: Record<P, string | string[]>;
  waitUntil(promise: Promise<unknown>): void;
};

export type PagesHandler<P extends string = never> = (context: PagesContext<P>) => Promise<Response> | Response;
