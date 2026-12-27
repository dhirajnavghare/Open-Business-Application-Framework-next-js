import { NextResponse } from "next/server";
import { pingDatabase } from "@/db";
import { getCryptoInventory } from "@/core/crypto";
import { getEnv } from "@/lib/env";

export async function GET() {
  try {
    const env = getEnv();
    const dbInfo = await pingDatabase();
    const crypto = getCryptoInventory();
    return NextResponse.json({
      status: "ok",
      platform: "OBAF",
      deploymentMode: env.DEPLOYMENT_MODE,
      standalone: env.NEXT_OUTPUT_MODE === "standalone",
      storageDriver: env.STORAGE_DRIVER,
      db: dbInfo,
      crypto: {
        provider: crypto.provider,
        isNativePqc: crypto.isNativePqc,
        nodeVersion: crypto.nodeVersion,
        opensslVersion: crypto.opensslVersion,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        status: "error",
        message: err instanceof Error ? err.message : "Health check failed",
      },
      { status: 503 },
    );
  }
}
