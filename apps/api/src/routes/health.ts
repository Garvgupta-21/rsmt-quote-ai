import { Router, type Request, type Response } from "express";
import type { Redis } from "ioredis";
import type { Pool } from "pg";
import { getLogger } from "@rsmt/shared";
import { publicRoute } from "../middleware/auth.js";

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err: unknown) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export function createHealthRouter(pool: Pool, redis: Redis): Router {
  const router = Router();

  router.get("/health", publicRoute(), async (_req: Request, res: Response) => {
    const log = getLogger();
    let postgresStatus: "ok" | "down" = "down";
    let redisStatus: "ok" | "down" = "down";

    try {
      await withTimeout(pool.query("SELECT 1"), 1500, "PostgreSQL check");
      postgresStatus = "ok";
    } catch (err: unknown) {
      log.warn({ err: err instanceof Error ? err.message : String(err) }, "PostgreSQL health check failed");
    }

    try {
      const pong = await withTimeout(redis.ping(), 1500, "Redis check");
      if (pong === "PONG") {
        redisStatus = "ok";
      }
    } catch (err: unknown) {
      log.warn({ err: err instanceof Error ? err.message : String(err) }, "Redis health check failed");
    }

    const allHealthy = postgresStatus === "ok" && redisStatus === "ok";
    const statusCode = allHealthy ? 200 : 503;

    res.status(statusCode).json({
      status: allHealthy ? "ok" : "degraded",
      checks: {
        postgres: postgresStatus,
        redis: redisStatus,
      },
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
