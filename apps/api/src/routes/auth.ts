import { Router, type Request, type Response } from "express";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { sessions, users, verifyPassword, type DbClient } from "@rsmt/db";
import type { Env } from "@rsmt/shared";
import {
  authenticate,
  createRequirePermission,
  hashSessionToken,
  publicRoute,
  SESSION_COOKIE_NAME,
} from "../middleware/auth.js";
import { recordAuditEvent } from "../services/audit.js";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export function createAuthRouter(db: DbClient, env: Env): Router {
  const router = Router();
  const requirePermission = createRequirePermission(db);

  const loginLimiter = rateLimit({
    windowMs: 5 * 60 * 1000, // 5 minutes
    limit: 5, // After 5 attempts, return 429 Too Many Requests (T2.6)
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many login attempts. Please try again later." },
  });

  router.post("/auth/login", publicRoute(), loginLimiter, async (req: Request, res: Response) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid email or password format" });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    const user = rows[0];
    const passwordOk = user
      ? await verifyPassword(user.passwordHash, parsed.data.password)
      : false;

    if (!user || !user.isActive || !passwordOk) {
      await recordAuditEvent(db, {
        entityType: "user",
        entityId: user?.id ?? email,
        action: "auth.login_failed",
        actorRole: user?.role ?? "ANONYMOUS",
        payload: { email },
      });
      // Identical error for wrong email and wrong password (T2.6)
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 60 * 60 * 1000);

    await db.insert(sessions).values({
      tokenHash,
      userId: user.id,
      expiresAt,
    });

    await recordAuditEvent(db, {
      entityType: "user",
      entityId: user.id,
      action: "auth.login_succeeded",
      actorRole: user.role,
      payload: { email: user.email },
    });

    res.cookie(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: env.NODE_ENV === "production",
      expires: expiresAt,
      path: "/",
    });

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    });
  });

  router.post("/auth/logout", publicRoute(), async (req: Request, res: Response) => {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (rawToken) {
      const tokenHash = hashSessionToken(rawToken);
      await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
      await recordAuditEvent(db, {
        entityType: "session",
        entityId: tokenHash.slice(0, 12),
        action: "auth.logout",
        actorRole: "USER",
      });
    }

    res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
    res.json({ ok: true });
  });

  router.get(
    "/auth/me",
    authenticate(db),
    requirePermission("rfq:read"),
    (req: Request, res: Response) => {
      res.json({ user: req.user });
    }
  );

  return router;
}
