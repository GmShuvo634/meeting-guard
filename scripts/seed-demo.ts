export {};

// Creates a demo meeting using the configured providers. With MEETING_PROVIDER=mock and MAILER=smtp
// invitations are delivered through your configured local SMTP server (e.g. Mailpit).
try {
  process.loadEnvFile(".env");
} catch {
  /* no .env file: rely on the environment */
}

async function main() {
  const { closeDb } = await import("../lib/db");
  const { runMigrations } = await import("../lib/db/migrate");
  const { createProtectedMeeting, getOrCreateHost } = await import("../lib/host/service");

  await runMigrations();
  const host = await getOrCreateHost(process.env.SEED_HOST_EMAIL ?? "host@example.com", "Demo Host");
  const startsAt = new Date(Date.now() + 10 * 60_000);
  const emails = (process.env.SEED_INVITEES ?? "ana@example.com bob@example.com").split(/[\s,]+/).join("\n");
  const res = await createProtectedMeeting(host, {
    title: "Demo: confidential board call",
    startsAt,
    endsAt: new Date(startsAt.getTime() + 60 * 60_000),
    emails,
    preset: "listed_guests",
  });
  console.log(`\nMeeting ${res.meeting.id}: ${res.sent} invitation(s) sent, ${res.failed} failed.`);
  await closeDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
