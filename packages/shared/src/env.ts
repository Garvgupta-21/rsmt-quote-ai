import { config as loadDotenv } from "dotenv";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required (e.g. postgresql://user:pass@localhost:5432/db)"),
  REDIS_URL: z.string().min(1, "REDIS_URL is required (e.g. redis://localhost:6379)"),
  LLM_PROVIDER: z.enum(["fake", "gemini"]).default("fake"),
  MAX_LLM_COST_PAISE_PER_RFQ: z.coerce.number().int().min(1).default(500),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
  GEMINI_EMBEDDING_MODEL: z.string().min(1).default("gemini-embedding-001"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(24),
  DEMO_SALES_PASSWORD: z.string().min(8).optional(),
  DEMO_ENGINEER_PASSWORD: z.string().min(8).optional(),
  DEMO_MANAGER_PASSWORD: z.string().min(8).optional(),
  DEMO_ADMIN_PASSWORD: z.string().min(8).optional(),
  STORAGE_DIR: z.string().min(1).default("./uploads"),
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(100).default(15),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Searches up from process.cwd() for .env (or pnpm-workspace.yaml) so relative
 * paths like STORAGE_DIR=./uploads resolve to the monorepo root in both api and worker.
 */
function findMonorepoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (existsSync(resolve(dir, ".env")) || existsSync(resolve(dir, "pnpm-workspace.yaml"))) {
      return dir;
    }
    const parent = resolve(dir, "..");
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

let cachedEnv: Env | null = null;

/**
 * Validates process.env at startup and exits immediately with a clear
 * list of missing/invalid variables instead of failing mid-request.
 */
export function loadEnv(): Env {
  if (cachedEnv) return cachedEnv;

  const rootDir = findMonorepoRoot();
  const envPath = resolve(rootDir, ".env");
  if (existsSync(envPath)) {
    loadDotenv({ path: envPath });
  }

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("\n");

    console.error(`\n[FATAL] Invalid or missing environment variables:\n${issues}\n`);
    process.exit(1);
  }

  cachedEnv = {
    ...parsed.data,
    STORAGE_DIR: resolve(rootDir, parsed.data.STORAGE_DIR),
  };
  return cachedEnv;
}
