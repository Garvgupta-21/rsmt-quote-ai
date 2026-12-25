import { Router, type Request, type Response } from "express";
import type { Queue } from "bullmq";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { auditEvents, rfqDocuments, users, type DbClient } from "@rsmt/db";
import { ROLES, type ParseDocumentJobData } from "@rsmt/shared";
import { authenticate, createRequirePermission } from "../middleware/auth.js";
import { recordAuditEvent } from "../services/audit.js";

const updateRoleSchema = z.object({
  role: z.enum(ROLES),
});

export function createAdminRouter(
  db: DbClient,
  queue: Queue<ParseDocumentJobData>
): Router {
  const router = Router();
  const requirePermission = createRequirePermission(db);

  router.get(
    "/admin/audit-events",
    authenticate(db),
    requirePermission("audit:read"),
    async (_req: Request, res: Response) => {
      const rows = await db
        .select()
        .from(auditEvents)
        .orderBy(desc(auditEvents.createdAt))
        .limit(50);
      res.json({ events: rows });
    }
  );

  router.patch(
    "/admin/users/:id/role",
    authenticate(db),
    requirePermission("user:manage"),
    async (req: Request, res: Response) => {
      const parsed = updateRoleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid role", allowedRoles: ROLES });
        return;
      }

      const targetId = String(req.params.id ?? "");
      const existingRows = await db
        .select()
        .from(users)
        .where(eq(users.id, targetId))
        .limit(1);

      const existing = existingRows[0];
      if (!existing) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      const [updated] = await db
        .update(users)
        .set({ role: parsed.data.role, updatedAt: new Date() })
        .where(eq(users.id, targetId))
        .returning({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
        });

      await recordAuditEvent(db, {
        entityType: "user",
        entityId: targetId,
        action: "user.role_changed",
        actorRole: req.user?.role ?? "ADMIN",
        payload: {
          changedByUserId: req.user?.id,
          fromRole: existing.role,
          toRole: parsed.data.role,
        },
      });

      res.json({ user: updated });
    }
  );

  router.get(
    "/admin/jobs/failed",
    authenticate(db),
    requirePermission("user:manage"),
    async (_req: Request, res: Response) => {
      const failedJobs = await queue.getFailed(0, 50);
      res.json({
        jobs: failedJobs.map((job) => ({
          id: job.id,
          name: job.name,
          data: job.data,
          failedReason: job.failedReason,
          attemptsMade: job.attemptsMade,
          timestamp: job.timestamp,
        })),
      });
    }
  );

  router.post(
    "/admin/jobs/:id/retry",
    authenticate(db),
    requirePermission("user:manage"),
    async (req: Request, res: Response) => {
      const jobId = String(req.params.id ?? "");
      const job = await queue.getJob(jobId);

      if (!job) {
        res.status(404).json({ error: "Job not found in queue" });
        return;
      }

      if (job.data?.documentId) {
        await db
          .update(rfqDocuments)
          .set({ status: "UPLOADED", errorMessage: null, updatedAt: new Date() })
          .where(eq(rfqDocuments.id, job.data.documentId));
      }

      await job.retry();

      await recordAuditEvent(db, {
        entityType: "bullmq_job",
        entityId: jobId,
        action: "job.retried",
        actorRole: req.user?.role ?? "ADMIN",
        payload: { documentId: job.data?.documentId },
      });

      res.json({ ok: true, jobId });
    }
  );

  return router;
}
