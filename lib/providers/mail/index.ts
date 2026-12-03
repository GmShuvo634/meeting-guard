import { getEnv } from "@/lib/env";
import { getEmailQueue, QueuedMailer } from "./queue";
import { SendGridMailer } from "./sendgrid";
import { SmtpMailer } from "./smtp";
import type { Mailer } from "./types";

let override: Mailer | undefined;
let cached: Mailer | undefined;

function createDirectMailer(): Mailer {
  const env = getEnv();
  if (env.MAILER === "sendgrid") {
    if (!env.SENDGRID_API_KEY || !env.SENDGRID_FROM) {
      throw new Error("MAILER=sendgrid requires SENDGRID_API_KEY and SENDGRID_FROM");
    }
    return new SendGridMailer(env.SENDGRID_API_KEY, env.SENDGRID_FROM);
  }
  if (!env.SMTP_HOST || !env.SMTP_FROM) {
    throw new Error("MAILER=smtp requires SMTP_HOST and SMTP_FROM");
  }
  return new SmtpMailer({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    from: env.SMTP_FROM,
  });
}

export function getMailer(): Mailer {
  if (override) return override;
  if (!cached) {
    const env = getEnv();
    const direct = createDirectMailer();
    if (env.REDIS_HOST) {
      const q = getEmailQueue(
        {
          host: env.REDIS_HOST,
          port: env.REDIS_PORT,
          password: env.REDIS_PASSWORD,
          tls: env.REDIS_TLS,
        },
        direct,
      );
      cached = new QueuedMailer(q, direct.name);
    } else {
      cached = direct;
    }
  }
  return cached;
}