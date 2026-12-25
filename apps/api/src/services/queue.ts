import { Queue } from "bullmq";
import { and, eq, lt } from "drizzle-orm";
import { Redis } from "ioredis";
import { rfqDocuments, type DbClient } from "@rsmt/db";
import {
  buildParseJobId,
  getLogger,
  logger,
  PARSE_DOCUMENT_QUEUE,
  type ParseDocumentJobData,
} from "@rsmt/shared";

export function createParseQueue(redisUrl: string): {
  queue: Queue<ParseDocumentJobData>;
  queueRedis: Redis;
} {
  const queueRedis = new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
  queueRedis.on("error", (err: Error) => {
    logger.warn({ err: err.message }, "BullMQ producer Redis error");
  });

  const queue = new Queue<ParseDocumentJobData>(PARSE_DOCUMENT_QUEUE, {
    connection: queueRedis,
    defaultJobOptions: {
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 2000,
      },
      removeOnComplete: { count: 200 },
      removeOnFail: false,
    },
  });

  return { queue, queueRedis };
}

/**
 * Best-effort enqueue with a 1.5s timeout so POST /rfqs still returns 202
 * even if Redis is temporarily down (T3.7).
 */
export async function enqueueParseDocument(
  queue: Queue<ParseDocumentJobData>,
  data: ParseDocumentJobData
): Promise<boolean> {
  const log = getLogger();
  const jobId = buildParseJobId(data.documentId, data.version);

  try {
    await Promise.race([
      queue.add("parse", data, { jobId }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Redis enqueue timed out")), 1500)
      ),
    ]);
    return true;
  } catch (err: unknown) {
    log.warn(
      { documentId: data.documentId, jobId, err: err instanceof Error ? err.message : String(err) },
      "Could not enqueue parse job right now; document remains UPLOADED for sweeper"
    );
    return false;
  }
}

/**
 * Periodically finds documents stuck in UPLOADED (e.g., uploaded while Redis was down)
 * and re-enqueues them using the same deterministic jobId (T3.7).
 */
export function startUploadedSweeper(
  db: DbClient,
  queue: Queue<ParseDocumentJobData>,
  intervalMs = 5000
): NodeJS.Timeout {
  return setInterval(() => {
    void (async () => {
      const cutoff = new Date(Date.now() - 3000);
      const stuckDocs = await db
        .select()
        .from(rfqDocuments)
        .where(and(eq(rfqDocuments.status, "UPLOADED"), lt(rfqDocuments.createdAt, cutoff)))
        .limit(20);

      for (const doc of stuckDocs) {
        await enqueueParseDocument(queue, {
          documentId: doc.id,
          rfqId: doc.rfqId,
          requestId: doc.requestId ?? `sweeper-${doc.id}`,
          version: doc.parseVersion,
        });
      }
    })().catch((err: unknown) => {
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, "UPLOADED sweeper error");
    });
  }, intervalMs);
}
