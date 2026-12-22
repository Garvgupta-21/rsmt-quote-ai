import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { getLogger, withRequestContext } from "@rsmt/shared";

/**
 * Attaches a unique requestId to every HTTP request and binds it into
 * AsyncLocalStorage so all downstream logs carry the same requestId.
 */
export function requestContextMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const headerId = req.header("x-request-id");
  const requestId = headerId && headerId.trim().length > 0 ? headerId.trim() : randomUUID();

  res.setHeader("x-request-id", requestId);

  const startMs = Date.now();

  withRequestContext({ requestId }, () => {
    const log = getLogger();
    log.info({ method: req.method, path: req.path }, "Incoming HTTP request");

    res.on("finish", () => {
      log.info(
        {
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          durationMs: Date.now() - startMs,
        },
        "HTTP request completed"
      );
    });

    next();
  });
}
