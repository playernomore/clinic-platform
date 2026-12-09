// OpenNext adapter config for Cloudflare Workers.
// Prerendered pages (sales page, /login, /pricing) are served read-only from
// the Worker's static assets, so no R2 bucket is needed. Clinic pages render
// per request. See https://opennext.js.org/cloudflare/caching
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
