import { z } from "zod";

const bool = z.enum(["true", "false"]).default("false").transform((v) => v === "true");

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  APP_URL: z.string().url().default("http://localhost:3000"),
  AUTH_SECRET: z.string().min(16, "AUTH_SECRET must be at least 16 characters"),
  OTP_SECRET: z.string().min(16, "OTP_SECRET must be at least 16 characters"),
  MEETING_PROVIDER: z.enum(["mock", "teams"]).default("mock"),
  MAILER: z.enum(["smtp", "sendgrid"]).default("smtp"),
  SENDGRID_API_KEY: z.string().optional(),
  SENDGRID_FROM: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  REDIS_HOST: z.string().optional(),
  REDIS_PORT: z.coerce.number().int().positive().default(6379),
  REDIS_PASSWORD: z.string().optional(),
  REDIS_TLS: bool,
  AUTH_DEV_LOGIN: bool,
  AUTH_MICROSOFT_ENTRA_ID_ID: z.string().optional(),
  AUTH_MICROSOFT_ENTRA_ID_SECRET: z.string().optional(),
  AUTH_MICROSOFT_ENTRA_ID_ISSUER: z.string().optional(),
  TRUST_PROXY: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  COUNTRY_HEADER: z.string().default("cf-ipcountry"),
  AUTO_MIGRATE: bool,
  AUDIT_RETENTION_DAYS: z.coerce.number().int().min(1).default(90),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Parsed lazily so `next build` does not need runtime secrets. */
export function getEnv(): Env {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`Invalid environment: ${issues}`);
    }
    cached = parsed.data;
    if (process.env.NODE_ENV === "production") {
      if (cached.AUTH_DEV_LOGIN) console.warn("[meeting-guard] WARNING: AUTH_DEV_LOGIN=true in production lets anyone sign in as a host.");
    }
  }
  return cached;
}

export function resetEnvCache() {
  cached = undefined;
}
