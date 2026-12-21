import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Let the dev server serve its scripts when the app is opened via this machine's LAN IP
  // (e.g. http://192.168.71.149:3000). Without this the page renders but never hydrates,
  // so no click/search/pager works. Dev-only; no effect on production builds.
  allowedDevOrigins: ["192.168.71.149"],
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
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
