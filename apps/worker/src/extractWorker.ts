import { UnrecoverableError, Worker, type Job } from "bullmq";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Redis } from "ioredis";
import {
  buildClarificationDraft,
  chunkBlocksForExtraction,
  evaluateLineRules,
  reconcileRowCount,
  verifyAndEvaluateLine,
  type ClarificationLineInput,
  type DetectedIssue,
  type VerifiedLineResult,
} from "@rsmt/core";
import {
  clarifications,
  documentBlocks,
  lineSpecs,
  llmCalls,
  rfqLines,
  rfqs,
  specIssues,
  type DbClient,
} from "@rsmt/db";
import {
  ambiguityResponseSchema,
  EXTRACT_SPECS_QUEUE,
  extractionResponseSchema,
  getLogger,
  logger,
  withRequestContext,
  type Env,
  type ExtractSpecsJobData,
} from "@rsmt/shared";
import { createLlmAdapter, loadPromptTemplate, type LlmAdapter } from "./llm/index.js";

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

async function runAmbiguityCheckIfNeeded(
  db: DbClient,
  llm: LlmAdapter,
  env: Env,
  rfqId: string,
  requestId: string,
  description: string,
  blockId: string | null
): Promise<Array<Record<string, unknown>>> {
  const spentPaise = await getRfqSpendPaise(db, rfqId);
  if (spentPaise >= env.MAX_LLM_COST_PAISE_PER_RFQ) {
    return [];
  }

  const ambiguityPrompt = await loadPromptTemplate(PROMPT_VERSION, "clarify-ambiguity");
  const result = await llm.interpretAmbiguity({
    promptVersion: PROMPT_VERSION,
    systemPrompt: ambiguityPrompt,
    description,
    blockId,
  });

  let outcome = "success";
  let interpretations: Array<Record<string, unknown>> = [];
  try {
    const parsed = ambiguityResponseSchema.safeParse(JSON.parse(result.rawJsonText));
    if (parsed.success) {
      interpretations = parsed.data.interpretations;
    } else {
      outcome = "validation_failed";
    }
  } catch {
    outcome = "validation_failed";
  }

  await db.insert(llmCalls).values({
    rfqId,
    requestId,
    provider: result.provider,
    promptVersion: `clarify-${PROMPT_VERSION}`,
    model: result.model,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    latencyMs: result.latencyMs,
    costPaise: result.costPaise,
    outcome,
  });

  return interpretations;
}

async function mergeCustomerReply(
  db: DbClient,
  rfqId: string,
  verifiedLines: VerifiedLineResult[]
): Promise<void> {
  const existingLines = await db
    .select()
    .from(rfqLines)
    .where(eq(rfqLines.rfqId, rfqId))
    .orderBy(asc(rfqLines.lineNumber));

  const replySpecsByField = new Map<string, VerifiedLineResult["specs"][number]>();
  for (const rLine of verifiedLines) {
    for (const s of rLine.specs) {
      if (s.status !== "missing" && s.rawValue) {
        replySpecsByField.set(s.fieldName, s);
      }
    }
  }

  await db.transaction(async (tx) => {
    const draftLines: ClarificationLineInput[] = [];

    for (const line of existingLines) {
      const openIssues = await tx
        .select()
        .from(specIssues)
        .where(and(eq(specIssues.lineId, line.id), eq(specIssues.status, "OPEN")));

      const existingSpecs = await tx
        .select()
        .from(lineSpecs)
        .where(eq(lineSpecs.lineId, line.id));
      const specByField = new Map(existingSpecs.map((s) => [s.fieldName, s]));

      for (const issue of openIssues) {
        if (!issue.fieldName) continue;
        const incoming = replySpecsByField.get(issue.fieldName);
        if (!incoming) continue;

        const currentSpec = specByField.get(issue.fieldName);
        if (currentSpec) {
          const historyEntry = {
            rawValue: currentSpec.rawValue,
            normalizedValue: currentSpec.normalizedValue,
            status: currentSpec.status,
            replacedAt: new Date().toISOString(),
          };
          await tx
            .update(lineSpecs)
            .set({
              evidenceQuote: incoming.evidenceQuote,
              blockId: incoming.blockId,
              reason: incoming.reason,
              rawValue: incoming.rawValue,
              normalizedValue: incoming.normalized?.value ?? null,
              normalizedUnit: incoming.normalized?.unit ?? null,
              status: incoming.status,
              evidenceVerified: incoming.evidenceVerified,
              previousValues: [...currentSpec.previousValues, historyEntry],
              updatedAt: new Date(),
            })
            .where(eq(lineSpecs.id, currentSpec.id));
        }

        await tx
          .update(specIssues)
          .set({ status: "RESOLVED", resolvedAt: new Date(), updatedAt: new Date() })
          .where(eq(specIssues.id, issue.id));
      }

      const refreshedSpecs = await tx
        .select()
        .from(lineSpecs)
        .where(eq(lineSpecs.lineId, line.id));

      const reEvaluated = evaluateLineRules({
        productFamily: line.productFamily,
        description: line.description,
        specs: refreshedSpecs.map((s) => ({
          fieldName: s.fieldName,
          rawValue: s.rawValue,
          normalizedValue: s.normalizedValue,
          normalizedUnit: s.normalizedUnit,
          engineerValue: s.engineerValue,
          status: s.status,
          evidenceQuote: s.evidenceQuote,
          blockId: s.blockId,
        })),
      });

      await tx
        .update(rfqLines)
        .set({
          lineStatus: reEvaluated.lineStatus,
          needsReview: reEvaluated.lineStatus !== "READY",
          updatedAt: new Date(),
        })
        .where(eq(rfqLines.id, line.id));

      const remainingOpen = await tx
        .select()
        .from(specIssues)
        .where(and(eq(specIssues.lineId, line.id), eq(specIssues.status, "OPEN")));

      if (remainingOpen.length > 0) {
        draftLines.push({
          lineNumber: line.lineNumber,
          description: line.description,
          issues: remainingOpen.map((i) => ({
            fieldName: i.fieldName,
            code: i.code,
            severity: i.severity,
            message: i.message,
            interpretations: i.interpretations as Array<{ label?: string; reason?: string }>,
          })),
        });
      }
    }

    const [rfqRow] = await tx.select().from(rfqs).where(eq(rfqs.id, rfqId)).limit(1);
    const draft = buildClarificationDraft({
      rfqTitle: rfqRow?.title ?? rfqId,
      lines: draftLines,
    });

    await tx.insert(clarifications).values({
      rfqId,
      status: "DRAFT",
      subject: draft.subject,
      bodyText: draft.bodyText,
    });

    const stillNeedsClarification = draftLines.length > 0;
    await tx
      .update(rfqs)
      .set({
        status: stillNeedsClarification ? "needs_clarification" : "ready_for_review",
        updatedAt: new Date(),
      })
      .where(eq(rfqs.id, rfqId));
  });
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

        const systemPrompt = await loadPromptTemplate(PROMPT_VERSION, "extract-specs");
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

        // Check if this RFQ already has lines from an earlier document (customer reply merge, T5.7)
        const existingLinesForRfq = await db
          .select({ id: rfqLines.id, documentId: rfqLines.documentId })
          .from(rfqLines)
          .where(eq(rfqLines.rfqId, rfqId));

        const isCustomerReply =
          existingLinesForRfq.length > 0 &&
          existingLinesForRfq.every((l) => l.documentId !== documentId);

        if (isCustomerReply) {
          await mergeCustomerReply(db, rfqId, allVerifiedLines);
          log.info({ rfqId, documentId }, "Merged customer reply into open spec issues");
          return;
        }

        // Phase 5: Run deterministic rule engine & call LLM ONLY for unsettled lines
        const evaluatedLines: Array<{
          line: VerifiedLineResult;
          lineStatus: string;
          issues: Array<DetectedIssue & { interpretations?: Array<Record<string, unknown>> }>;
        }> = [];

        for (const line of allVerifiedLines) {
          const ruleEval = evaluateLineRules({
            productFamily: line.productFamily,
            description: line.description,
            specs: line.specs.map((s) => ({
              fieldName: s.fieldName,
              rawValue: s.rawValue,
              normalizedValue: s.normalized?.value ?? null,
              normalizedUnit: s.normalized?.unit ?? null,
              engineerValue: null,
              status: s.status,
              evidenceQuote: s.evidenceQuote,
              blockId: s.blockId,
            })),
          });

          const enrichedIssues: Array<
            DetectedIssue & { interpretations?: Array<Record<string, unknown>> }
          > = [];

          for (const issue of ruleEval.issues) {
            if (issue.code === "VAGUE_PRODUCT" && ruleEval.needsLlmAmbiguityCheck) {
              const interps = await runAmbiguityCheckIfNeeded(
                db,
                llm,
                env,
                rfqId,
                requestId,
                line.description,
                blocks[0]?.blockId ?? null
              );
              enrichedIssues.push({ ...issue, interpretations: interps });
            } else {
              enrichedIssues.push(issue);
            }
          }

          evaluatedLines.push({
            line,
            lineStatus: ruleEval.lineStatus,
            issues: enrichedIssues,
          });
        }

        const rowWarning = reconcileRowCount(expectedTableDataRows, allVerifiedLines.length);
        if (rowWarning && allVerifiedLines[0]) {
          allVerifiedLines[0].needsReview = true;
          allVerifiedLines[0].reviewReasons.push(rowWarning);
        }

        const anyNeedsReview =
          Boolean(rowWarning) || evaluatedLines.some((e) => e.lineStatus !== "READY");

        await db.transaction(async (tx) => {
          await tx.delete(rfqLines).where(eq(rfqLines.documentId, documentId));

          const draftInputs: ClarificationLineInput[] = [];

          for (const entry of evaluatedLines) {
            const [insertedLine] = await tx
              .insert(rfqLines)
              .values({
                rfqId,
                documentId,
                lineNumber: entry.line.lineNumber,
                productFamily: entry.line.productFamily,
                description: entry.line.description,
                lineStatus: entry.lineStatus,
                needsReview: entry.lineStatus !== "READY" || entry.line.needsReview,
                reviewReasons: entry.line.reviewReasons,
              })
              .returning({ id: rfqLines.id });

            if (!insertedLine) continue;

            if (entry.line.specs.length > 0) {
              await tx.insert(lineSpecs).values(
                entry.line.specs.map((s) => ({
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

            if (entry.issues.length > 0) {
              await tx.insert(specIssues).values(
                entry.issues.map((issue) => ({
                  rfqId,
                  lineId: insertedLine.id,
                  fieldName: issue.fieldName,
                  code: issue.code,
                  severity: issue.severity,
                  status: "OPEN",
                  message: issue.message,
                  evidence: issue.evidence,
                  interpretations: issue.interpretations ?? [],
                }))
              );

              draftInputs.push({
                lineNumber: entry.line.lineNumber,
                description: entry.line.description,
                issues: entry.issues,
              });
            }
          }

          if (draftInputs.length > 0) {
            const [rfqRow] = await tx.select().from(rfqs).where(eq(rfqs.id, rfqId)).limit(1);
            const draft = buildClarificationDraft({
              rfqTitle: rfqRow?.title ?? rfqId,
              lines: draftInputs,
            });
            if (draft.questionCount > 0) {
              await tx.insert(clarifications).values({
                rfqId,
                status: "DRAFT",
                subject: draft.subject,
                bodyText: draft.bodyText,
              });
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
            linesExtracted: evaluatedLines.length,
            anyNeedsReview,
          },
          "Spec extraction & rule evaluation completed"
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
