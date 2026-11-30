export {};

try {
  process.loadEnvFile(".env");
} catch {
  /* no .env file */
}

async function main() {
  const { closeDb } = await import("../lib/db");
  const { runMigrations } = await import("../lib/db/migrate");
  await runMigrations();
  console.log("Migrations applied.");
  await closeDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
