import type { NextConfig } from "next";

const isStandalone = process.env.NEXT_OUTPUT_MODE === "standalone";

const nextConfig: NextConfig = {
  // Conditional standalone output:
  // - Docker VPS: NEXT_OUTPUT_MODE=standalone -> minimal self-contained bundle
  // - Hostinger hPanel Managed Node.js Git deploy: default -> standard `next start`
  output: isStandalone ? "standalone" : undefined,
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: [
    "mysql2",
    "@react-pdf/renderer",
    "qrcode",
    "pino",
    "xlsx",
  ],
  images: {
    unoptimized: true,
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "8mb",
    },
  },
};

export default nextConfig;
