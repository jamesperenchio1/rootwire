import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // separate build folders let a QA run and a dev server work side by side (NEXT_DIST_DIR=.next-qa pnpm build)
  distDir: process.env.NEXT_DIST_DIR || '.next',
  devIndicators: false, // the dev badge sat on top of the phone tab bar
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
