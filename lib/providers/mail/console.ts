import { logger } from "@/lib/logger";
import type { Mailer, MailMessage } from "./types";

/**
 * Development mailer: prints the message (including the personal link) to the server log.
 * Never use in production: the log would contain working join links.
 */
export class ConsoleMailer implements Mailer {
  readonly name = "console";
  async send(message: MailMessage) {
    // Intentionally bypasses redaction: this is the dev "inbox".
    console.log(`\n--- MAIL (console) to ${message.to} ---\n${message.subject}\n\n${message.text}\n---------------------------\n`);
    logger.info({ to: message.to, subject: message.subject }, "mail.console");
    return { id: `console-${Date.now()}` };
  }
}
