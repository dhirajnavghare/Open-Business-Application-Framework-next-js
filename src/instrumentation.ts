export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const [{ ensureBootSelfTest }, { logger }] = await Promise.all([
      import("@/core/crypto/selftest"),
      import("@/lib/logger"),
    ]);
    try {
      const report = await ensureBootSelfTest();
      logger.info(
        {
          provider: report.provider,
          durationMs: report.durationMs,
          checks: Object.keys(report.checks),
        },
        "OBAF Post-Quantum Crypto boot self-test passed",
      );
    } catch (err) {
      logger.fatal({ err }, "OBAF Post-Quantum Crypto boot self-test FAILED — failing closed");
      throw err;
    }
  }
}
