import { getEnv } from "@/lib/env";
import { ConsoleMailer } from "./console";
import { SendGridMailer } from "./sendgrid";
import type { Mailer } from "./types";

let override: Mailer | undefined;
let cached: Mailer | undefined;

export function getMailer(): Mailer {
  if (override) return override;
  if (!cached) {
    const env = getEnv();
    if (env.MAILER === "sendgrid") {
      if (!env.SENDGRID_API_KEY || !env.SENDGRID_FROM) {
        throw new Error("MAILER=sendgrid requires SENDGRID_API_KEY and SENDGRID_FROM");
      }
      cached = new SendGridMailer(env.SENDGRID_API_KEY, env.SENDGRID_FROM);
    } else {
      cached = new ConsoleMailer();
    }
  }
  return cached;
}

/** Tests only. */
export function setMailerForTests(m: Mailer | undefined) {
  override = m;
}
