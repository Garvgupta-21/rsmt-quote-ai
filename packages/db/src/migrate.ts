import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { loadEnv, logger } from "@rsmt/shared";
import { createDb, createDbPool } from "./client.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

async function runMigrations(): Promise<void> {
  const env = loadEnv();
  const pool = createDbPool(env.DATABASE_URL);
  const db = createDb(pool);

  try {
    const migrationsFolder = resolve(__dirname, "../drizzle");
    logger.info({ migrationsFolder }, "Running PostgreSQL migrations");
    await migrate(db, { migrationsFolder });
    logger.info("Migrations completed successfully");
  } finally {
    await pool.end();
  }
}

runMigrations().catch((err: unknown) => {
  logger.error({ err }, "Migration failed");
  process.exit(1);
});
