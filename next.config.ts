import path from "node:path";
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
  // "/" has nothing of its own: send it to Home before rendering. A page that calls redirect()
  // fails Next 16's instant-navigation check in dev ("Could not validate `instant`").
  async redirects() {
    return [{ source: "/", destination: "/home", permanent: false }];
  },
  turbopack: {
    // A stray package-lock.json in the parent folder made Next guess the wrong root.
    root: path.resolve("."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
