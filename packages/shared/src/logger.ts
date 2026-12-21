import { AsyncLocalStorage } from "node:async_hooks";
import pino, { type Logger } from "pino";

export interface LogContext {
  requestId: string;
  jobId?: string;
}

const contextStorage = new AsyncLocalStorage<LogContext>();

export const logger: Logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { service: "rsmt-quote-ai" },
  timestamp: pino.stdTimeFunctions.isoTime,
});

/**
 * Runs `fn` inside an async context carrying `requestId` (and optional `jobId`)
 * so every downstream log call automatically includes those fields.
 */
export function withRequestContext<T>(context: LogContext, fn: () => T): T {
  return contextStorage.run(context, fn);
}

export function getRequestId(): string | undefined {
  return contextStorage.getStore()?.requestId;
}

/**
 * Returns a child logger bound to the active requestId/jobId, or the base logger
 * if called outside a request/job context (e.g., during startup).
 */
export function getLogger(): Logger {
  const ctx = contextStorage.getStore();
  if (!ctx) return logger;
  return logger.child(ctx);
}
