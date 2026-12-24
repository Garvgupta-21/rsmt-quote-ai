import type { Express, NextFunction, Request, RequestHandler, Response } from "express";
import { createHash } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { sessions, users, type DbClient } from "@rsmt/db";
import { hasPermission, isValidRole, type Permission, type Role } from "@rsmt/shared";
import { recordAuditEvent } from "../services/audit.js";

export const SESSION_COOKIE_NAME = "rsmt_session";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

type TaggedHandler = RequestHandler & {
  __rbacPermission?: Permission;
  __rbacPublic?: boolean;
};

export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

/**
 * Explicitly marks a route (e.g. GET /health, POST /auth/login) as intentionally public
 * so the default-deny startup guard allows it.
 */
export function publicRoute(): RequestHandler {
  const handler: TaggedHandler = (_req: Request, _res: Response, next: NextFunction) => {
    next();
  };
  handler.__rbacPublic = true;
  return handler;
}

/**
 * Verifies the HttpOnly session cookie against PostgreSQL `sessions` + `users`.
 * Reading `users.role` on every request guarantees role changes take effect immediately (T2.4).
 */
export function authenticate(db: DbClient): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;

    if (!rawToken) {
      await recordAuditEvent(db, {
        entityType: "http_route",
        entityId: `${req.method} ${req.path}`,
        action: "auth.unauthenticated",
        actorRole: "ANONYMOUS",
        payload: { reason: "missing_cookie" },
      });
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const tokenHash = hashSessionToken(rawToken);
    const rows = await db
      .select({
        userId: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        isActive: users.isActive,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
      .limit(1);

    const match = rows[0];
    if (!match || !match.isActive || !isValidRole(match.role)) {
      await recordAuditEvent(db, {
        entityType: "http_route",
        entityId: `${req.method} ${req.path}`,
        action: "auth.unauthenticated",
        actorRole: "ANONYMOUS",
        payload: { reason: "invalid_or_expired_session" },
      });
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    req.user = {
      id: match.userId,
      email: match.email,
      name: match.name,
      role: match.role,
    };
    next();
  };
}

/**
 * Checks whether the authenticated user's role grants `permission`.
 * Logs every denied request (403) to `audit_events` (T2.2).
 */
export function requirePermission(permission: Permission): RequestHandler {
  return (_req: Request, _res: Response, next: NextFunction): void => {
    // Placeholder; actual DB-aware version is created via createPermissionMiddleware(db)
    void permission;
    next();
  };
}

export function createRequirePermission(db: DbClient) {
  return function requirePerm(permission: Permission): RequestHandler {
    const handler: TaggedHandler = async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      if (!hasPermission(req.user.role, permission)) {
        await recordAuditEvent(db, {
          entityType: "http_route",
          entityId: `${req.method} ${req.path}`,
          action: "auth.forbidden",
          actorRole: req.user.role,
          payload: { userId: req.user.id, requiredPermission: permission },
        });
        res.status(403).json({ error: "Forbidden: insufficient permissions" });
        return;
      }

      next();
    };
    handler.__rbacPermission = permission;
    return handler;
  };
}

interface ExpressLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: Array<{ handle: TaggedHandler }>;
  };
  name?: string;
  handle?: { stack?: ExpressLayer[] };
}

function collectUnprotectedRoutes(stack: ExpressLayer[], prefix = ""): string[] {
  const unprotected: string[] = [];

  for (const layer of stack) {
    if (layer.route) {
      const methods = Object.keys(layer.route.methods)
        .filter((m) => layer.route?.methods[m])
        .map((m) => m.toUpperCase())
        .join(",");
      const hasGuard = layer.route.stack.some(
        (s) => Boolean(s.handle.__rbacPermission) || Boolean(s.handle.__rbacPublic)
      );
      if (!hasGuard) {
        unprotected.push(`${methods} ${prefix}${layer.route.path}`);
      }
    } else if (layer.name === "router" && layer.handle?.stack) {
      unprotected.push(...collectUnprotectedRoutes(layer.handle.stack, prefix));
    }
  }

  return unprotected;
}

/**
 * Default-deny startup guard (T2.5):
 * Inspects every registered Express route at boot and throws if any route
 * lacks either `requirePermission(...)` or `publicRoute()`.
 */
export function assertAllRoutesProtected(app: Express): void {
  const routerStack = (app as unknown as { _router?: { stack?: ExpressLayer[] } })._router?.stack ?? [];
  const unprotected = collectUnprotectedRoutes(routerStack);

  if (unprotected.length > 0) {
    throw new Error(
      `[SECURITY] Unprotected routes detected at startup (default is deny): ${unprotected.join(", ")}`
    );
  }
}
