import { Router, type NextFunction, type Request, type Response } from "express";
import type { Queue } from "bullmq";
import { createHash, randomUUID } from "node:crypto";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import multer from "multer";
import { documentBlocks, rfqDocuments, rfqs, type DbClient } from "@rsmt/db";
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

  return router;
}
