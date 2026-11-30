export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.AUTO_MIGRATE === "true") {
    const { runMigrations } = await import("./lib/db/migrate");
    await runMigrations();
  }
}
