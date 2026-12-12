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
  // demo-only deployment (demo.care.veltysolutions.com, fail-closed in proxy.ts), and
  // /settings/billing is the in-app billing page (subscription and payment-proof upload).
  async redirects() {
    return [
      { source: "/admin/growth", destination: "/admin/sales", permanent: true },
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
