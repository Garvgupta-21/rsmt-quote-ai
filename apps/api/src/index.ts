import express from "express";
import { Redis } from "ioredis";
import { createDbPool } from "@rsmt/db";
import { loadEnv, logger } from "@rsmt/shared";
import { requestContextMiddleware } from "./middleware/requestContext.js";
import { createHealthRouter } from "./routes/health.js";

// Fail-fast env validation before opening DB/Redis connections (T1.4)
const env = loadEnv();

const pool = createDbPool(env.DATABASE_URL);
pool.on("error", (err: Error) => {
  logger.warn({ err: err.message }, "PostgreSQL idle pool error");
});

const redis = new Redis(env.REDIS_URL, {
  // Keep retries bounded so /health fails fast instead of hanging when Redis is down (T1.3)
  maxRetriesPerRequest: 1,
  connectTimeout: 1500,
});
// Attach an error listener so Redis going down never crashes the Node process
redis.on("error", (err: Error) => {
  logger.warn({ err: err.message }, "Redis client error");
});

const app = express();
app.use(express.json());
app.use(requestContextMiddleware);
app.use(createHealthRouter(pool, redis));

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, nodeEnv: env.NODE_ENV }, "API server listening");
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "Shutting down API server");
  server.close();
  await Promise.allSettled([pool.end(), redis.quit()]);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
