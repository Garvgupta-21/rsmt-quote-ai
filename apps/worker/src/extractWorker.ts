import { UnrecoverableError, Worker, type Job } from "bullmq";
import { asc, eq, sql } from "drizzle-orm";
import type { Redis } from "ioredis";
import {
  chunkBlocksForExtraction,
  reconcileRowCount,
  verifyAndEvaluateLine,
  type VerifiedLineResult,
} from "@rsmt/core";
import {
  documentBlocks,
  lineSpecs,
  llmCalls,
  rfqLines,
  rfqs,
  type DbClient,
} from "@rsmt/db";
import {
  EXTRACT_SPECS_QUEUE,
  extractionResponseSchema,
  getLogger,
  logger,
  withRequestContext,
  type Env,
  type ExtractSpecsJobData,
} from "@rsmt/shared";
import { createLlmAdapter, loadPromptTemplate } from "./llm/index.js";

const PROMPT_VERSION = "v1";

async function getRfqSpendPaise(db: DbClient, rfqId: string): Promise<number> {
  const [row] = await db
    .select({
      total: sql<number>`COALESCE(SUM(${llmCalls.costPaise}), 0)::int`,
    })
    .from(llmCalls)
    .where(eq(llmCalls.rfqId, rfqId));
  return Number(row?.total ?? 0);
}

export function startExtractWorker(
  db: DbClient,
  redis: Redis,
  env: Env
): Worker<ExtractSpecsJobData> {
  const llm = createLlmAdapter(env);

  const worker = new Worker<ExtractSpecsJobData>(
    EXTRACT_SPECS_QUEUE,
    async (job: Job<ExtractSpecsJobData>) => {
      const { rfqId, documentId, requestId } = job.data;

      await withRequestContext({ requestId, jobId: job.id ?? documentId }, async () => {
        const log = getLogger();
        log.info({ rfqId, documentId, provider: llm.providerName }, "Starting spec extraction job");

        const blocks = await db
          .select()
          .from(documentBlocks)
          .where(eq(documentBlocks.documentId, documentId))
          .orderBy(asc(documentBlocks.blockIndex));

        if (blocks.length === 0) {
          log.warn({ documentId }, "No document blocks found for extraction");
          return;
        }

        const blockTextById = new Map(blocks.map((b) => [b.blockId, b.text]));
        const { chunks, expectedTableDataRows } = chunkBlocksForExtraction(
          blocks.map((b) => ({
            blockId: b.blockId,
            kind: b.kind,
            text: b.text,
            location: b.location,
          })),
          25
        );

        const systemPrompt = await loadPromptTemplate(PROMPT_VERSION);
        const allVerifiedLines: VerifiedLineResult[] = [];
        let lineCounter = 1;

        for (const chunk of chunks) {
          const spentPaise = await getRfqSpendPaise(db, rfqId);
          if (spentPaise >= env.MAX_LLM_COST_PAISE_PER_RFQ) {
            await db.insert(llmCalls).values({
              rfqId,
              requestId,
              provider: llm.providerName,
              promptVersion: PROMPT_VERSION,
              model: env.GEMINI_MODEL,
              outcome: "cost_capped",
              errorMessage: `Spend ${spentPaise} paise reached cap ${env.MAX_LLM_COST_PAISE_PER_RFQ} paise`,
            });
            throw new UnrecoverableError("RFQ exceeded MAX_LLM_COST_PAISE_PER_RFQ");
          }

          let result = await llm.extractSpecs({
            promptVersion: PROMPT_VERSION,
            systemPrompt,
            blocks: chunk.blocks,
          });

          let parsedJson: unknown;
          let validationError: string | undefined;
          try {
            parsedJson = JSON.parse(result.rawJsonText);
          } catch (e: unknown) {
            validationError = e instanceof Error ? e.message : "Invalid JSON";
          }

          let validated = validationError
            ? null
            : extractionResponseSchema.safeParse(parsedJson);

          let outcome = "success";

          // Allow 1 validation retry sending the exact Zod/JSON error back to the model
          if (!validated || !validated.success) {
            const errText =
              validationError ??
              validated?.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") ??
              "Schema mismatch";

            await db.insert(llmCalls).values({
              rfqId,
              requestId,
              provider: result.provider,
              promptVersion: PROMPT_VERSION,
              model: result.model,
              promptTokens: result.promptTokens,
              completionTokens: result.completionTokens,
              latencyMs: result.latencyMs,
              costPaise: result.costPaise,
              outcome: "validation_failed",
              errorMessage: errText,
            });

            result = await llm.extractSpecs({
              promptVersion: PROMPT_VERSION,
              systemPrompt,
              blocks: chunk.blocks,
              validationError: errText,
            });

            try {
              const retryJson: unknown = JSON.parse(result.rawJsonText);
              validated = extractionResponseSchema.safeParse(retryJson);
              outcome = validated.success ? "retried_success" : "validation_failed";
            } catch {
              outcome = "validation_failed";
              validated = null;
            }
          }

          await db.insert(llmCalls).values({
            rfqId,
            requestId,
            provider: result.provider,
            promptVersion: PROMPT_VERSION,
            model: result.model,
            promptTokens: result.promptTokens,
            completionTokens: result.completionTokens,
            latencyMs: result.latencyMs,
            costPaise: result.costPaise,
            outcome,
          });

          if (!validated || !validated.success) {
            throw new Error("LLM output failed schema validation after 1 retry");
          }

          for (const rawLine of validated.data.lines) {
            const evaluated = verifyAndEvaluateLine(
              { ...rawLine, line_number: lineCounter },
              blockTextById
            );
            allVerifiedLines.push(evaluated);
            lineCounter += 1;
          }
        }

        const rowWarning = reconcileRowCount(expectedTableDataRows, allVerifiedLines.length);
        if (rowWarning && allVerifiedLines[0]) {
          allVerifiedLines[0].needsReview = true;
          allVerifiedLines[0].reviewReasons.push(rowWarning);
        }

        const anyNeedsReview =
          Boolean(rowWarning) || allVerifiedLines.some((l) => l.needsReview);

        // Idempotent write: delete old lines for this document & re-insert cleanly
        await db.transaction(async (tx) => {
          await tx.delete(rfqLines).where(eq(rfqLines.documentId, documentId));

          for (const line of allVerifiedLines) {
            const [insertedLine] = await tx
              .insert(rfqLines)
              .values({
                rfqId,
                documentId,
                lineNumber: line.lineNumber,
                productFamily: line.productFamily,
                description: line.description,
                needsReview: line.needsReview,
                reviewReasons: line.reviewReasons,
              })
              .returning({ id: rfqLines.id });

            if (line.specs.length > 0 && insertedLine) {
              await tx.insert(lineSpecs).values(
                line.specs.map((s) => ({
                  lineId: insertedLine.id,
                  fieldName: s.fieldName,
                  evidenceQuote: s.evidenceQuote,
                  blockId: s.blockId,
                  reason: s.reason,
                  rawValue: s.rawValue,
                  normalizedValue: s.normalized?.value ?? null,
                  normalizedUnit: s.normalized?.unit ?? null,
                  status: s.status,
                  note: s.note ?? null,
                  evidenceVerified: s.evidenceVerified,
                }))
              );
            }
          }

          await tx
            .update(rfqs)
            .set({
              status: anyNeedsReview ? "needs_clarification" : "ready_for_review",
              updatedAt: new Date(),
            })
            .where(eq(rfqs.id, rfqId));
        });

        log.info(
          {
            rfqId,
            documentId,
            linesExtracted: allVerifiedLines.length,
            anyNeedsReview,
            rowWarning,
          },
          "Spec extraction completed"
        );
      });
    },
    { connection: redis, concurrency: 1 }
  );

  worker.on("failed", (job, err) => {
    logger.error(
      { jobId: job?.id, rfqId: job?.data?.rfqId, err: err.message },
      "Extract specs job failed"
    );
  });

  logger.info({ queue: EXTRACT_SPECS_QUEUE, provider: llm.providerName }, "Extract worker started");
  return worker;
}
