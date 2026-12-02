export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Opaque correlation metadata for the mail provider (never shown to the recipient). */
  customArgs?: Record<string, string>;
};

export interface Mailer {
  readonly name: string;
  send(message: MailMessage): Promise<{ id?: string }>;
}
