import { auditEvents, type DbClient } from "@rsmt/db";
import { getLogger, getRequestId } from "@rsmt/shared";

export interface AuditInput {
  entityType: string;
  entityId: string;
  action: string;
  actorRole: string;
  payload?: Record<string, unknown>;
}

/**
 * Persists an immutable security/workflow event into `audit_events`
 * stamped with the active AsyncLocalStorage requestId.
 */
export async function recordAuditEvent(
  db: DbClient,
  input: AuditInput
): Promise<void> {
  const requestId = getRequestId() ?? null;
  try {
    await db.insert(auditEvents).values({
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      actorRole: input.actorRole,
      requestId,
      payload: input.payload ?? {},
    });
  } catch (err: unknown) {
    getLogger().error(
      { err: err instanceof Error ? err.message : String(err), action: input.action },
      "Failed to write audit event"
    );
  }
}
