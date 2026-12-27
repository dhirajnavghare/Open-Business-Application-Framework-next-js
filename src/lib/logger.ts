import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "production" ? "info" : "debug"),
  base: { service: "obaf-platform" },
  redact: {
    paths: [
      "password",
      "token",
      "secret",
      "authorization",
      "cookie",
      "gstin",
      "pan",
      "bankDetails",
      "*.password",
      "*.secret",
      "*.token",
      "*.apiKey",
    ],
    censor: "[REDACTED]",
  },
});
