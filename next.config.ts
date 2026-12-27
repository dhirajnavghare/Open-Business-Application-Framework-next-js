import type { NextConfig } from "next";

const isStandalone = process.env.NEXT_OUTPUT_MODE === "standalone";

const nextConfig: NextConfig = {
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
  ],
  images: {
    unoptimized: true,
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "8mb",
    },
    // Hostinger's build sandbox blocks loopback TCP sockets required by Turbopack's
    // default childProcesses runtime, and Node 24.13.1+ falls back unless forced.
    turbopackPluginRuntimeStrategy:
      process.env.TURBOPACK_RUNTIME_STRATEGY === "childProcesses"
        ? "childProcesses"
        : "forceWorkerThreads",
  },
};

export default nextConfig;
