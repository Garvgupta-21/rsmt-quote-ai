import cookieParser from "cookie-parser";
import express from "express";
import { Redis } from "ioredis";
import { createDb, createDbPool } from "@rsmt/db";
import { loadEnv, LocalDiskStorageAdapter, logger } from "@rsmt/shared";
import { assertAllRoutesProtected } from "./middleware/auth.js";
import { requestContextMiddleware } from "./middleware/requestContext.js";
import { createAdminRouter } from "./routes/admin.js";
import { createAuthRouter } from "./routes/auth.js";
import { createHealthRouter } from "./routes/health.js";
import { createRfqsRouter } from "./routes/rfqs.js";
import { createParseQueue, startUploadedSweeper } from "./services/queue.js";

// Fail-fast env validation before opening DB/Redis connections (T1.4)
const env = loadEnv();

const pool = createDbPool(env.DATABASE_URL);
pool.on("error", (err: Error) => {
  logger.warn({ err: err.message }, "PostgreSQL idle pool error");
});
const db = createDb(pool);

const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 1,
  connectTimeout: 1500,
});
redis.on("error", (err: Error) => {
  logger.warn({ err: err.message }, "Redis client error");
});

const storage = new LocalDiskStorageAdapter(env.STORAGE_DIR);
const { queue, queueRedis } = createParseQueue(env.REDIS_URL);
const sweeperTimer = startUploadedSweeper(db, queue);

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use(requestContextMiddleware);

app.use(createHealthRouter(pool, redis));
app.use(createAuthRouter(db, env));
app.use(createAdminRouter(db, queue));
app.use(createRfqsRouter(db, env, storage, queue));

// Fail at startup if any route lacks requirePermission(...) or publicRoute() (T2.5)
assertAllRoutesProtected(app);

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, nodeEnv: env.NODE_ENV }, "API server listening");
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "Shutting down API server");
  clearInterval(sweeperTimer);
  server.close();
  await Promise.allSettled([queue.close(), queueRedis.quit(), pool.end(), redis.quit()]);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
