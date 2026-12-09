/**
 * The slice of the Cloudflare Workers runtime these functions use, declared
 * here so they type-check without @cloudflare/workers-types (and from the
 * parent repository's tsconfig).
 */
export interface R2ObjectBody {
  body: ReadableStream;
  size: number;
  httpMetadata?: { contentType?: string };
}

export interface R2Bucket {
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | Blob | string,
    options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> },
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
  delete(key: string): Promise<void>;
}

export interface Env {
  VELTY_BUCKET: R2Bucket;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

export interface PagesContext<E> {
  request: Request;
  env: E;
  params: Record<string, string | string[]>;
}

export type PagesFunction<E = Env> = (context: PagesContext<E>) => Response | Promise<Response>;
