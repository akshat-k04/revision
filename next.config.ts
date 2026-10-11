import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Fully static site — exports to ./out, deployable to Vercel/any CDN.
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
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
