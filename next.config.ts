import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The live vision route reads the committed test images from disk; make sure
  // Vercel bundles them into that serverless function.
  outputFileTracingIncludes: {
    "/api/vision-eval": ["./public/vision/**/*"],
  },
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
