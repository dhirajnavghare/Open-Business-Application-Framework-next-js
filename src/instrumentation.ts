export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const [{ ensureBootSelfTest }, { runAutoMigrations }, { logger }] = await Promise.all([
      import("@/core/crypto/selftest"),
      import("@/db/auto-migrate"),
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

    try {
      const mig = await runAutoMigrations();
      if (mig.ran) {
        logger.info({ source: mig.source }, "OBAF database migrations verified/applied automatically on startup");
      } else {
        logger.info({ reason: mig.skippedReason }, "OBAF auto-migration skipped");
      }
    } catch (err) {
      logger.fatal({ err }, "OBAF automatic database migration FAILED");
      throw err;
    }
  }
}
