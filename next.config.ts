import type { NextConfig } from "next";

// Cache Components (and partial prefetching) hang page renders on Cloudflare
// Workers with the current OpenNext adapter, so the Cloudflare build
// (`npm run cf:build`, which sets CLOUDFLARE_BUILD=1) turns them off.
// Track https://github.com/opennextjs/opennextjs-cloudflare/pull/1318
const onCloudflare = process.env.CLOUDFLARE_BUILD === "1";

const nextConfig: NextConfig = {
  cacheComponents: !onCloudflare,
  partialPrefetching: !onCloudflare,
  // The Control Panel's Growth page is now Sales.
  async redirects() {
    return [{ source: "/admin/growth", destination: "/admin/sales", permanent: true }];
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
