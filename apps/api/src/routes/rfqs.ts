import { Router, type NextFunction, type Request, type Response } from "express";
import type { Queue } from "bullmq";
import { createHash, randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, gt, inArray } from "drizzle-orm";
import multer from "multer";
import { z } from "zod";
import {
  clarifications,
  documentBlocks,
  lineSpecs,
  llmCalls,
  rfqDocuments,
  rfqLines,
  rfqs,
  specIssues,
  type DbClient,
} from "@rsmt/db";
import {
  getRequestId,
  type Env,
  type ParseDocumentJobData,
  type StorageAdapter,
} from "@rsmt/shared";
import { authenticate, createRequirePermission } from "../middleware/auth.js";
import { recordAuditEvent } from "../services/audit.js";
import { sniffUploadedFile } from "../services/fileSniff.js";
import { enqueueParseDocument } from "../services/queue.js";

export function createRfqsRouter(
  db: DbClient,
  env: Env,
  storage: StorageAdapter,
  queue: Queue<ParseDocumentJobData>
): Router {
  const router = Router();
  const requirePermission = createRequirePermission(db);

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024 },
  });

  function handleUploadMiddleware(req: Request, res: Response, next: NextFunction): void {
    upload.single("file")(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({
          error: `File exceeds maximum allowed size of ${env.MAX_UPLOAD_MB} MB`,
        });
        return;
      }
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : "Upload failed" });
        return;
      }
      next();
    });
  }

  router.post(
    "/rfqs",
    authenticate(db),
    requirePermission("rfq:upload"),
    handleUploadMiddleware,
    async (req: Request, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: "Missing multipart file field named 'file'" });
        return;
      }

      const sniff = await sniffUploadedFile(req.file.buffer, req.file.originalname);
      if (!sniff.ok) {
        res.status(400).json({ error: sniff.reason });
        return;
      }

      const sha256 = createHash("sha256").update(req.file.buffer).digest("hex");
      const requestId = getRequestId() ?? randomUUID();
      const bodyRfqId =
        typeof req.body?.rfqId === "string" && req.body.rfqId.trim().length > 0
          ? req.body.rfqId.trim()
          : null;

      let rfqId = bodyRfqId;

      if (rfqId) {
        const existingRfq = await db
          .select({ id: rfqs.id })
          .from(rfqs)
          .where(eq(rfqs.id, rfqId))
          .limit(1);
        if (!existingRfq[0]) {
          res.status(404).json({ error: "Target RFQ not found" });
          return;
        }

        // Duplicate rule (T3.8): same SHA-256 hash on the same RFQ is not processed again
        const existingDoc = await db
          .select()
          .from(rfqDocuments)
          .where(and(eq(rfqDocuments.rfqId, rfqId), eq(rfqDocuments.sha256, sha256)))
          .limit(1);

        if (existingDoc[0]) {
          res.status(202).json({
            rfqId,
            documentId: existingDoc[0].id,
            status: existingDoc[0].status,
            duplicate: true,
          });
          return;
        }
      } else {
        // Guard against accidental double-clicks / repeated uploads by the same user within 5 minutes
        const forceNew = req.query.force === "true";
        if (!forceNew) {
          const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
          const recentDup = await db
            .select({
              id: rfqDocuments.id,
              rfqId: rfqDocuments.rfqId,
              status: rfqDocuments.status,
            })
            .from(rfqDocuments)
            .innerJoin(rfqs, eq(rfqDocuments.rfqId, rfqs.id))
            .where(
              and(
                eq(rfqs.createdByUserId, req.user!.id),
                eq(rfqDocuments.sha256, sha256),
                gt(rfqDocuments.createdAt, fiveMinutesAgo)
              )
            )
            .orderBy(desc(rfqDocuments.createdAt))
            .limit(1);

          if (recentDup[0]) {
            res.status(202).json({
              rfqId: recentDup[0].rfqId,
              documentId: recentDup[0].id,
              status: recentDup[0].status,
              duplicate: true,
              message:
                "Same file was already uploaded recently; pass ?force=true to create a new RFQ anyway.",
            });
            return;
          }
        }

        const title =
          typeof req.body?.title === "string" && req.body.title.trim().length > 0
            ? req.body.title.trim()
            : req.file.originalname;

        const [createdRfq] = await db
          .insert(rfqs)
          .values({
            title,
            source: "upload",
            status: "received",
            createdByUserId: req.user!.id,
          })
          .returning({ id: rfqs.id });

        rfqId = createdRfq!.id;
      }

      const documentId = randomUUID();
      const storageKey = `rfqs/${rfqId}/${documentId}-${req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`;

      await storage.save(storageKey, req.file.buffer);

      await db.insert(rfqDocuments).values({
        id: documentId,
        rfqId,
        originalFilename: req.file.originalname,
        mimeType: sniff.mimeType,
        sizeBytes: req.file.size,
        sha256,
        storageKey,
        status: "UPLOADED",
        parseVersion: 1,
        requestId,
      });

      await recordAuditEvent(db, {
        entityType: "rfq_document",
        entityId: documentId,
        action: "rfq.document_uploaded",
        actorRole: req.user!.role,
        payload: { rfqId, filename: req.file.originalname, mimeType: sniff.mimeType, sha256 },
      });

      await enqueueParseDocument(queue, {
        documentId,
        rfqId,
        requestId,
        version: 1,
      });

      res.status(202).json({
        rfqId,
        documentId,
        status: "UPLOADED",
        duplicate: false,
      });
    }
  );

  router.get(
    "/rfqs/:id",
    authenticate(db),
    requirePermission("rfq:read"),
    async (req: Request, res: Response) => {
      const rfqId = String(req.params.id ?? "");
      const rfqRows = await db.select().from(rfqs).where(eq(rfqs.id, rfqId)).limit(1);
      const rfq = rfqRows[0];

      if (!rfq) {
        res.status(404).json({ error: "RFQ not found" });
        return;
      }

      const docs = await db
        .select({
          id: rfqDocuments.id,
          parentDocumentId: rfqDocuments.parentDocumentId,
          originalFilename: rfqDocuments.originalFilename,
          mimeType: rfqDocuments.mimeType,
          sizeBytes: rfqDocuments.sizeBytes,
          sha256: rfqDocuments.sha256,
          status: rfqDocuments.status,
          parseVersion: rfqDocuments.parseVersion,
          errorMessage: rfqDocuments.errorMessage,
          createdAt: rfqDocuments.createdAt,
        })
        .from(rfqDocuments)
        .where(eq(rfqDocuments.rfqId, rfqId))
        .orderBy(asc(rfqDocuments.createdAt));

      const docIds = docs.map((d) => d.id);
      const blockCountMap = new Map<string, number>();
      if (docIds.length > 0) {
        const counts = await db
          .select({
            documentId: documentBlocks.documentId,
            value: count(),
          })
          .from(documentBlocks)
          .where(inArray(documentBlocks.documentId, docIds))
          .groupBy(documentBlocks.documentId);
        for (const row of counts) {
          blockCountMap.set(row.documentId, Number(row.value));
        }
      }

      res.json({
        rfq,
        documents: docs.map((doc) => ({
          ...doc,
          blockCount: blockCountMap.get(doc.id) ?? 0,
        })),
      });
    }
  );

  router.get(
    "/rfqs/:id/documents/:docId/blocks",
    authenticate(db),
    requirePermission("rfq:read"),
    async (req: Request, res: Response) => {
      const rfqId = String(req.params.id ?? "");
      const docId = String(req.params.docId ?? "");

      const docRows = await db
        .select({ id: rfqDocuments.id })
        .from(rfqDocuments)
        .where(and(eq(rfqDocuments.id, docId), eq(rfqDocuments.rfqId, rfqId)))
        .limit(1);

      if (!docRows[0]) {
        res.status(404).json({ error: "Document not found on this RFQ" });
        return;
      }

      const blocks = await db
        .select()
        .from(documentBlocks)
        .where(eq(documentBlocks.documentId, docId))
        .orderBy(asc(documentBlocks.blockIndex));

      res.json({ documentId: docId, blocks });
    }
  );

  router.get(
    "/rfqs/:id/lines",
    authenticate(db),
    requirePermission("rfq:read"),
    async (req: Request, res: Response) => {
      const rfqId = String(req.params.id ?? "");
      const lines = await db
        .select()
        .from(rfqLines)
        .where(eq(rfqLines.rfqId, rfqId))
        .orderBy(asc(rfqLines.lineNumber));

      const lineIds = lines.map((l) => l.id);
      const specsByLine = new Map<string, Array<typeof lineSpecs.$inferSelect>>();
      if (lineIds.length > 0) {
        const specs = await db
          .select()
          .from(lineSpecs)
          .where(inArray(lineSpecs.lineId, lineIds));
        for (const spec of specs) {
          const list = specsByLine.get(spec.lineId) ?? [];
          list.push(spec);
          specsByLine.set(spec.lineId, list);
        }
      }

      const calls = await db
        .select()
        .from(llmCalls)
        .where(eq(llmCalls.rfqId, rfqId))
        .orderBy(desc(llmCalls.createdAt));

      const totalCostPaise = calls.reduce((acc, c) => acc + c.costPaise, 0);

      res.json({
        rfqId,
        lines: lines.map((l) => ({
          ...l,
          specs: specsByLine.get(l.id) ?? [],
        })),
        llmCalls: calls,
        totalCostPaise,
      });
    }
  );

  const correctionSchema = z.object({
    engineerValue: z.string().min(1),
    engineerNote: z.string().optional(),
  });

  router.patch(
    "/rfqs/:id/lines/:lineId/specs/:field",
    authenticate(db),
    requirePermission("spec:confirm"),
    async (req: Request, res: Response) => {
      const parsed = correctionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "engineerValue is required" });
        return;
      }

      const rfqId = String(req.params.id ?? "");
      const lineId = String(req.params.lineId ?? "");
      const fieldName = String(req.params.field ?? "");

      const lineRows = await db
        .select({ id: rfqLines.id })
        .from(rfqLines)
        .where(and(eq(rfqLines.id, lineId), eq(rfqLines.rfqId, rfqId)))
        .limit(1);

      if (!lineRows[0]) {
        res.status(404).json({ error: "RFQ line not found" });
        return;
      }

      // Non-destructive update: stores engineerValue alongside original rawValue
      const [updated] = await db
        .update(lineSpecs)
        .set({
          engineerValue: parsed.data.engineerValue,
          engineerNote: parsed.data.engineerNote ?? null,
          correctedByUserId: req.user!.id,
          correctedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(lineSpecs.lineId, lineId), eq(lineSpecs.fieldName, fieldName)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: `Spec field '${fieldName}' not found on line` });
        return;
      }

      await recordAuditEvent(db, {
        entityType: "line_spec",
        entityId: updated.id,
        action: "spec.corrected",
        actorRole: req.user!.role,
        payload: {
          rfqId,
          lineId,
          fieldName,
          originalRawValue: updated.rawValue,
          engineerValue: updated.engineerValue,
        },
      });

      res.json({ spec: updated });
    }
  );

  router.get(
    "/rfqs/:id/clarifications",
    authenticate(db),
    requirePermission("rfq:read"),
    async (req: Request, res: Response) => {
      const rfqId = String(req.params.id ?? "");
      const issues = await db
        .select()
        .from(specIssues)
        .where(eq(specIssues.rfqId, rfqId))
        .orderBy(asc(specIssues.createdAt));

      const drafts = await db
        .select()
        .from(clarifications)
        .where(eq(clarifications.rfqId, rfqId))
        .orderBy(desc(clarifications.createdAt));

      res.json({ rfqId, issues, clarifications: drafts });
    }
  );

  const editClarificationSchema = z.object({
    subject: z.string().min(1).optional(),
    bodyText: z.string().min(1).optional(),
    action: z.enum(["save", "send"]).default("save"),
  });

  router.patch(
    "/rfqs/:id/clarifications/:clarId",
    authenticate(db),
    requirePermission("clarification:send"),
    async (req: Request, res: Response) => {
      const parsed = editClarificationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid clarification payload" });
        return;
      }

      const rfqId = String(req.params.id ?? "");
      const clarId = String(req.params.clarId ?? "");

      const isSend = parsed.data.action === "send";
      const [updated] = await db
        .update(clarifications)
        .set({
          ...(parsed.data.subject ? { subject: parsed.data.subject } : {}),
          ...(parsed.data.bodyText ? { bodyText: parsed.data.bodyText } : {}),
          editedByUserId: req.user!.id,
          ...(isSend
            ? { status: "SENT", sentByUserId: req.user!.id, sentAt: new Date() }
            : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(clarifications.id, clarId), eq(clarifications.rfqId, rfqId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: "Clarification draft not found" });
        return;
      }

      await recordAuditEvent(db, {
        entityType: "clarification",
        entityId: updated.id,
        action: isSend ? "clarification.sent" : "clarification.edited",
        actorRole: req.user!.role,
        payload: { rfqId, status: updated.status },
      });

      res.json({ clarification: updated });
    }
  );

  const assumptionSchema = z.object({
    fieldName: z.string().min(1),
    assumedValue: z.string().min(1),
    reason: z.string().min(1),
  });

  router.post(
    "/rfqs/:id/lines/:lineId/assumptions",
    authenticate(db),
    requirePermission("spec:confirm"),
    async (req: Request, res: Response) => {
      const parsed = assumptionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "fieldName, assumedValue, and reason are required" });
        return;
      }

      const rfqId = String(req.params.id ?? "");
      const lineId = String(req.params.lineId ?? "");

      const [line] = await db
        .select()
        .from(rfqLines)
        .where(and(eq(rfqLines.id, lineId), eq(rfqLines.rfqId, rfqId)))
        .limit(1);

      if (!line) {
        res.status(404).json({ error: "RFQ line not found" });
        return;
      }

      const [assumption] = await db
        .insert(specIssues)
        .values({
          rfqId,
          lineId,
          fieldName: parsed.data.fieldName,
          code: "ASSUMPTION",
          severity: "WARNING",
          status: "OPEN",
          message: `Assumed ${parsed.data.fieldName} = ${parsed.data.assumedValue} (${parsed.data.reason})`,
          evidence: [{ approvedBy: req.user!.id, reason: parsed.data.reason }],
          resolvedByUserId: req.user!.id,
          resolvedAt: new Date(),
        })
        .returning();

      // Also resolve any open MISSING_FIELD blocker for that field and store engineerValue
      await db
        .update(specIssues)
        .set({ status: "RESOLVED", resolvedByUserId: req.user!.id, resolvedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(specIssues.lineId, lineId),
            eq(specIssues.fieldName, parsed.data.fieldName),
            eq(specIssues.code, "MISSING_FIELD"),
            eq(specIssues.status, "OPEN")
          )
        );

      await db
        .update(lineSpecs)
        .set({
          engineerValue: parsed.data.assumedValue,
          engineerNote: `ASSUMPTION: ${parsed.data.reason}`,
          correctedByUserId: req.user!.id,
          correctedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(lineSpecs.lineId, lineId), eq(lineSpecs.fieldName, parsed.data.fieldName)));

      await recordAuditEvent(db, {
        entityType: "spec_issue",
        entityId: assumption!.id,
        action: "spec.assumption_recorded",
        actorRole: req.user!.role,
        payload: { rfqId, lineId, ...parsed.data },
      });

      res.status(201).json({ assumption });
    }
  );

  return router;
}
