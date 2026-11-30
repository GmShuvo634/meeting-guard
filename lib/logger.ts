import pino from "pino";

// Never log tokens, OTP codes, or meeting join URLs. Redact defensively.
export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: { paths: ["token", "code", "joinUrl", "*.token", "*.code", "*.joinUrl"], censor: "[redacted]" },
});
