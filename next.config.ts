import type { NextConfig } from "next";

// Cache Components (and partial prefetching) hang page renders on Cloudflare
// Workers with the current OpenNext adapter, so the Cloudflare build
// (`npm run cf:build`, which sets CLOUDFLARE_BUILD=1) turns them off.
// Track https://github.com/opennextjs/opennextjs-cloudflare/pull/1318
const onCloudflare = process.env.CLOUDFLARE_BUILD === "1";

const nextConfig: NextConfig = {
  cacheComponents: !onCloudflare,
  partialPrefetching: !onCloudflare,
  async redirects() {
    // Only on the app's own address: clinic sites on their own domains keep these paths.
    const onApp = [{ type: "host" as const, value: "care.veltysolutions.com" }];
    return [
      // The Control Panel's Growth page is now Sales.
      { source: "/admin/growth", destination: "/admin/sales", permanent: true },
      // VELTY routing map (2026-12-12): care.veltysolutions.com/demo and /settings/billing.
      { source: "/demo", has: onApp, destination: "https://demo.care.veltysolutions.com/", permanent: false },
      { source: "/settings/billing", has: onApp, destination: "/app/subscription", permanent: false },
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
