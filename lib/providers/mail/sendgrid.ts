import sgMail from "@sendgrid/mail";
import { logger } from "@/lib/logger";
import type { Mailer, MailMessage } from "./types";

const MAX_ATTEMPTS = 3;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** SendGrid error shape: `code` is the HTTP status; `response.body.errors` holds details. */
function isTransient(err: unknown) {
  const status = (err as { code?: number }).code;
  return status === 429 || (typeof status === "number" && status >= 500);
}

export class SendGridMailer implements Mailer {
  readonly name = "sendgrid";
  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    sgMail.setApiKey(apiKey);
  }

  async send(message: MailMessage) {
    let lastError: unknown;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const [res] = await sgMail.send({
          to: message.to,
          from: this.from,
          subject: message.subject,
          text: message.text,
          html: message.html,
          customArgs: message.customArgs,
          // Links are personal and single use: keep every form of click/open tracking off so
          // SendGrid does not rewrite or pre-fetch them.
          trackingSettings: {
            clickTracking: { enable: false, enableText: false },
            openTracking: { enable: false },
            ganalytics: { enable: false },
          },
        });
        return { id: res.headers["x-message-id"] as string | undefined };
      } catch (err) {
        lastError = err;
        if (!isTransient(err) || attempt === MAX_ATTEMPTS) break;
        const retryAfter = Number((err as { response?: { headers?: Record<string, string> } }).response?.headers?.["retry-after"]);
        const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5_000) : 400 * 2 ** (attempt - 1);
        logger.warn({ status: (err as { code?: number }).code, attempt }, "mail.sendgrid_retry");
        await sleep(delay);
      }
    }
    throw lastError;
  }
}
