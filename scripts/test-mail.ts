export {};

// Test script to send a sample email to devilshuvo32@gmail.com using both implemented mail providers.
// Usage: npx tsx scripts/test-mail.ts [recipientEmail]
try {
  process.loadEnvFile(".env");
} catch {
  /* no .env file: rely on the environment */
}

async function main() {
  const { getEnv } = await import("../lib/env");
  const { SendGridMailer } = await import("../lib/providers/mail/sendgrid");
  const { SmtpMailer } = await import("../lib/providers/mail/smtp");
  const { otpEmail } = await import("../lib/providers/mail/templates");

  const to = process.argv[2] ?? "devilshuvo32@gmail.com";
  const env = getEnv();

  const buildMessage = (providerLabel: string) =>
    otpEmail({
      to,
      code: "123456",
      meetingTitle: `Meeting Guard Mail Test (${providerLabel})`,
      ttlMinutes: 10,
    });

  let failures = 0;

  // 1. SendGrid provider
  if (env.SENDGRID_API_KEY && env.SENDGRID_FROM) {
    console.log(`[sendgrid] Sending test email to ${to}...`);
    try {
      const mailer = new SendGridMailer(env.SENDGRID_API_KEY, env.SENDGRID_FROM);
      const res = await mailer.send(buildMessage("SendGrid"));
      console.log(`[sendgrid] Sent successfully. Message ID: ${res.id ?? "(none)"}`);
    } catch (err) {
      failures += 1;
      console.error("[sendgrid] Failed:", err);
    }
  } else {
    console.log("[sendgrid] Skipped (SENDGRID_API_KEY or SENDGRID_FROM is not set).");
  }

  // 2. SMTP (Nodemailer) provider
  if (env.SMTP_HOST && env.SMTP_FROM) {
    console.log(`[smtp] Sending test email to ${to} via ${env.SMTP_HOST}:${env.SMTP_PORT}...`);
    try {
      const mailer = new SmtpMailer({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
        from: env.SMTP_FROM,
      });
      const res = await mailer.send(buildMessage("SMTP"));
      console.log(`[smtp] Sent successfully. Message ID: ${res.id ?? "(none)"}`);
    } catch (err) {
      failures += 1;
      console.error("[smtp] Failed:", err);
    }
  } else {
    console.log("[smtp] Skipped (SMTP_HOST or SMTP_FROM is not set).");
  }

  if (failures > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
