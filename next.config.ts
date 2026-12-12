import type { NextConfig } from "next";

// Cache Components (and partial prefetching) hang page renders on Cloudflare
// Workers with the current OpenNext adapter, so the Cloudflare build
// (`npm run cf:build`, which sets CLOUDFLARE_BUILD=1) turns them off.
// Track https://github.com/opennextjs/opennextjs-cloudflare/pull/1318
const onCloudflare = process.env.CLOUDFLARE_BUILD === "1";
const DEMO_HOST = "demo.care.veltysolutions.com";

const nextConfig: NextConfig = {
  cacheComponents: !onCloudflare,
  partialPrefetching: !onCloudflare,
  // The Control Panel's Growth page is now Sales.
  // Route map (2026-12-12): care.veltysolutions.com/demo opens the sales demo, which stays on its own
  // demo-only deployment (demo.care.veltysolutions.com, fail-closed in proxy.ts).
  // (/settings/billing, the billing page with proof upload, is routed in proxy.ts.)
  async redirects() {
    return [
      { source: "/admin/growth", destination: "/admin/sales", permanent: true },
      // 032: the audit log moved under Settings (the query string, i.e. the filters, is kept).
      { source: "/app/audit", destination: "/app/settings/audit", permanent: true },
      // Card only (2026-12-12): the GCash/bank proof page is gone; paying happens on Subscription.
      { source: "/app/settings/billing", destination: "/app/subscription", permanent: false },
      { source: "/settings/billing", destination: "/app/subscription", permanent: false },
      { source: "/demo", has: [{ type: "host", value: DEMO_HOST }], destination: "/", permanent: false },
      { source: "/demo", missing: [{ type: "host", value: DEMO_HOST }], destination: `https://${DEMO_HOST}/`, permanent: false },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
