import { Queue, UnrecoverableError, Worker, type Job } from "bullmq";
import { createHash, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { Redis } from "ioredis";
import {
  createDb,
  createDbPool,
  documentBlocks,
  rfqDocuments,
  rfqs,
} from "@rsmt/db";
import {
  buildExtractJobId,
  buildParseJobId,
  EXTRACT_SPECS_QUEUE,
  getLogger,
  loadEnv,
  LocalDiskStorageAdapter,
  logger,
  PARSE_DOCUMENT_QUEUE,
  withRequestContext,
  type ExtractSpecsJobData,
  type ParseDocumentJobData,
} from "@rsmt/shared";
import { startExtractWorker } from "./extractWorker.js";
import { parseDocumentBuffer, PermanentParseError } from "./parsers/index.js";

const env = loadEnv();
const pool = createDbPool(env.DATABASE_URL);
pool.on("error", (err: Error) => {
  logger.warn({ err: err.message }, "PostgreSQL idle pool error in worker");
});
const db = createDb(pool);
const storage = new LocalDiskStorageAdapter(env.STORAGE_DIR);

const workerRedis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});
workerRedis.on("error", (err: Error) => {
  logger.warn({ err: err.message }, "Worker Redis error");
});

const childQueue = new Queue<ParseDocumentJobData>(PARSE_DOCUMENT_QUEUE, {
  connection: workerRedis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 2000 },
    removeOnComplete: { count: 200 },
    removeOnFail: false,
  },
});

const extractQueue = new Queue<ExtractSpecsJobData>(EXTRACT_SPECS_QUEUE, {
  connection: workerRedis,
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: "exponential", delay: 2000 },
    removeOnComplete: { count: 200 },
    removeOnFail: false,
  },
});

async function processParseJob(job: Job<ParseDocumentJobData>): Promise<void> {
  const { documentId, rfqId, requestId } = job.data;

  await withRequestContext({ requestId, jobId: job.id ?? documentId }, async () => {
    const log = getLogger();
    log.info({ documentId, rfqId, attempt: job.attemptsMade + 1 }, "Starting document parse job");

    const docRows = await db
      .select()
      .from(rfqDocuments)
      .where(eq(rfqDocuments.id, documentId))
      .limit(1);

    const doc = docRows[0];
    if (!doc) {
      throw new UnrecoverableError(`Document ${documentId} not found`);
    }

    await db
      .update(rfqDocuments)
      .set({ status: "PARSING", errorMessage: null, updatedAt: new Date() })
      .where(eq(rfqDocuments.id, documentId));

    await db
      .update(rfqs)
      .set({ status: "parsing", updatedAt: new Date() })
      .where(and(eq(rfqs.id, rfqId), eq(rfqs.status, "received")));

    const buffer = await storage.read(doc.storageKey);

    let parseResult;
    try {
      parseResult = await parseDocumentBuffer(doc.mimeType, buffer);
    } catch (err: unknown) {
      if (err instanceof PermanentParseError) {
        await db
          .update(rfqDocuments)
          .set({ status: "FAILED", errorMessage: err.message, updatedAt: new Date() })
          .where(eq(rfqDocuments.id, documentId));
        log.warn({ documentId, err: err.message }, "Permanent parse error (no retry)");
        throw new UnrecoverableError(err.message);
      }
      throw err;
    }

    const childJobsToEnqueue: ParseDocumentJobData[] = [];

    // Idempotent transaction (T3.6): delete old blocks and re-insert in one atomic unit
    await db.transaction(async (tx) => {
      await tx.delete(documentBlocks).where(eq(documentBlocks.documentId, documentId));

      if (parseResult.blocks.length > 0) {
        await tx.insert(documentBlocks).values(
          parseResult.blocks.map((block, index) => ({
            documentId,
            blockIndex: index,
            blockId: block.blockId,
            kind: block.kind,
            text: block.text,
            location: block.location,
          }))
        );
      }

      // Spawn child documents for .eml attachments (T3.3)
      for (const att of parseResult.attachments) {
        const attSha256 = createHash("sha256").update(att.content).digest("hex");
        const existingChild = await tx
          .select({ id: rfqDocuments.id })
          .from(rfqDocuments)
          .where(and(eq(rfqDocuments.rfqId, rfqId), eq(rfqDocuments.sha256, attSha256)))
          .limit(1);

        if (existingChild[0]) continue;

        const childId = randomUUID();
        const safeName = att.filename.replace(/[^a-zA-Z0-9._-]/g, "_");
        const childStorageKey = `rfqs/${rfqId}/${childId}-${safeName}`;
        await storage.save(childStorageKey, att.content);

        await tx.insert(rfqDocuments).values({
          id: childId,
          rfqId,
          parentDocumentId: documentId,
          originalFilename: att.filename,
          mimeType: att.mimeType,
          sizeBytes: att.content.length,
          sha256: attSha256,
          storageKey: childStorageKey,
          status: "UPLOADED",
          parseVersion: 1,
          requestId,
        });

        childJobsToEnqueue.push({
          documentId: childId,
          rfqId,
          requestId,
          version: 1,
        });
      }

      await tx
        .update(rfqDocuments)
        .set({ status: "PARSED", errorMessage: null, updatedAt: new Date() })
        .where(eq(rfqDocuments.id, documentId));
    });

    for (const childJob of childJobsToEnqueue) {
      await childQueue.add("parse", childJob, {
        jobId: buildParseJobId(childJob.documentId, childJob.version),
      });
    }

    // Chain Phase 4 spec extraction automatically after parsing succeeds
    if (parseResult.blocks.length > 0) {
      await extractQueue.add(
        "extract",
        {
          rfqId,
          documentId,
          requestId,
          version: doc.parseVersion,
        },
        { jobId: buildExtractJobId(documentId, doc.parseVersion) }
      );
    }

    log.info(
      {
        documentId,
        blockCount: parseResult.blocks.length,
        attachmentsSpawned: childJobsToEnqueue.length,
      },
      "Document parse completed"
    );
  });
}

const worker = new Worker<ParseDocumentJobData>(
  PARSE_DOCUMENT_QUEUE,
  processParseJob,
  {
    connection: workerRedis,
    concurrency: 2,
  }
);

worker.on("stalled", (jobId) => {
  logger.warn({ jobId }, "BullMQ job stalled — will be re-queued");
});

worker.on("failed", (job, err) => {
  const maxAttempts = job?.opts.attempts ?? 1;
  const isFinal =
    err instanceof UnrecoverableError ||
    (job ? job.attemptsMade >= maxAttempts : true);

  logger.error(
    {
      jobId: job?.id,
      documentId: job?.data?.documentId,
      requestId: job?.data?.requestId,
      attemptsMade: job?.attemptsMade,
      isFinal,
      err: err.message,
    },
    "Document parse job failed"
  );

  if (isFinal && job?.data?.documentId) {
    void db
      .update(rfqDocuments)
      .set({ status: "FAILED", errorMessage: err.message, updatedAt: new Date() })
      .where(eq(rfqDocuments.id, job.data.documentId));
  }
});

const extractWorker = startExtractWorker(db, workerRedis, env);

logger.info({ queue: PARSE_DOCUMENT_QUEUE }, "Parse worker started and listening");

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "Shutting down parse worker gracefully");
  await worker.close();
  await extractWorker.close();
  await childQueue.close();
  await extractQueue.close();
  await Promise.allSettled([workerRedis.quit(), pool.end()]);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
