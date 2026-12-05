import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",          // small Docker image (see web/Dockerfile)
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Admin uploads Databank exports through a Server Action (default limit 1 MB).
    serverActions: { bodySizeLimit: "25mb" },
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
