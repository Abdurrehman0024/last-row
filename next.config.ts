import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Deploy safety: never ship voice recordings, the private lecture transcript or env files in the
  // server bundle, even if a file read is ever traced too widely. Keys are route globs, values are
  // globs from the project root (node_modules/next/dist/docs/.../next-config-js/output.md).
  outputFileTracingExcludes: {
    "/*": ["samples/**", "private/**", "**/*.m4a", "**/*.m4a.json", ".env*"],
    "/**": ["samples/**", "private/**", "**/*.m4a", "**/*.m4a.json", ".env*"],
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
