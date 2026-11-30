import sgMail from "@sendgrid/mail";
import type { Mailer, MailMessage } from "./types";

export class SendGridMailer implements Mailer {
  readonly name = "sendgrid";
  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    sgMail.setApiKey(apiKey);
  }
  async send(message: MailMessage) {
    const [res] = await sgMail.send({
      to: message.to,
      from: this.from,
      subject: message.subject,
      text: message.text,
      html: message.html,
      // Links are personal and single use: keep click tracking off so SendGrid does not rewrite or pre-fetch them.
      trackingSettings: { clickTracking: { enable: false, enableText: false }, openTracking: { enable: false } },
    });
    return { id: res.headers["x-message-id"] as string | undefined };
  }
}
