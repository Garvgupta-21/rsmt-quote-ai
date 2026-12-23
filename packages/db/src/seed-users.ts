import { count } from "drizzle-orm";
import { loadEnv, logger } from "@rsmt/shared";
import { createDb, createDbPool } from "./client.js";
import { hashPassword } from "./password.js";
import { users } from "./schema.js";

async function seedUsers(): Promise<void> {
  const env = loadEnv();

  const missing: string[] = [];
  if (!env.DEMO_SALES_PASSWORD) missing.push("DEMO_SALES_PASSWORD");
  if (!env.DEMO_ENGINEER_PASSWORD) missing.push("DEMO_ENGINEER_PASSWORD");
  if (!env.DEMO_MANAGER_PASSWORD) missing.push("DEMO_MANAGER_PASSWORD");
  if (!env.DEMO_ADMIN_PASSWORD) missing.push("DEMO_ADMIN_PASSWORD");

  if (missing.length > 0) {
    console.error(
      `\n[FATAL] Missing demo user passwords in .env: ${missing.join(", ")}\n`
    );
    process.exit(1);
  }

  const demoAccounts = [
    {
      email: "sales@rsmt.example",
      name: "Demo Sales Engineer",
      role: "SALES",
      password: env.DEMO_SALES_PASSWORD!,
    },
    {
      email: "engineer@rsmt.example",
      name: "Demo Product Engineer",
      role: "ENGINEER",
      password: env.DEMO_ENGINEER_PASSWORD!,
    },
    {
      email: "manager@rsmt.example",
      name: "Demo Sales Manager",
      role: "MANAGER",
      password: env.DEMO_MANAGER_PASSWORD!,
    },
    {
      email: "admin@rsmt.example",
      name: "Demo System Admin",
      role: "ADMIN",
      password: env.DEMO_ADMIN_PASSWORD!,
    },
  ];

  const pool = createDbPool(env.DATABASE_URL);
  const db = createDb(pool);

  try {
    for (const account of demoAccounts) {
      const passwordHash = await hashPassword(account.password);
      await db
        .insert(users)
        .values({
          email: account.email,
          name: account.name,
          role: account.role,
          passwordHash,
          isActive: true,
        })
        .onConflictDoNothing({ target: users.email });
    }

    const [userCount] = await db.select({ value: count() }).from(users);
    logger.info({ usersTotal: userCount?.value ?? 0 }, "Demo users seed completed (idempotent)");
  } finally {
    await pool.end();
  }
}

seedUsers().catch((err: unknown) => {
  logger.error({ err }, "Demo users seed failed");
  process.exit(1);
});
