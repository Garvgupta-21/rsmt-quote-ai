---
tags: [rsmt-project, phase-1, study-notes, revision]
status: active
---

# Phase 1 Study Notes — Plain-English Revision Guide

> [!TIP]
> Linked from [[phase-1]] and [[phase-1-decisions]]. Use this note to revise every file and concept from Phase 1 in 5 minutes before interviews.

---

## 1. Every File We Created in Phase 1 (Plain English)

### Slice A — Monorepo, TypeScript, Lint & Docker Infra
- **`package.json` (root):** The master control panel holding shortcuts (`pnpm build`, `pnpm lint`, `pnpm db:migrate`, `pnpm db:seed`) so you can run commands across all folders from one place.
- **`pnpm-workspace.yaml`:** A 3-line map telling `pnpm` that our project lives in `apps/*` and `packages/*`, so internal packages link locally without publishing to npm.
- **`tsconfig.base.json`:** Our strict TypeScript rulebook (`strict: true`, `noUncheckedIndexedAccess: true`) that forces us to check for `undefined` array items before crashing at runtime.
- **`eslint.config.mjs`:** Automated code-quality checker ("spellcheck for code") that catches unused variables and bans `any` types across the monorepo.
- **`.gitignore`:** Prevents huge generated folders (`node_modules/`, `dist/`) and secret files (`.env`) from ever being uploaded to GitHub.
- **`.env.example`:** A safe template showing *which* settings someone needs to run the app locally, with placeholder values only.
- **`docker-compose.yml`:** Starts PostgreSQL (`pgvector/pgvector:pg17`) and Redis (`redis:7-alpine` with `noeviction` + `appendonly yes`) in isolated containers with health checks and persistent named volumes (`pgdata`, `redisdata`).
- **`docker/postgres/init.sql`:** Runs once on first database startup to enable `vector` ([[pgvector]]) and `pg_trgm` ([[pg_trgm]]).
- **`README.md`:** Step-by-step quick-start guide so anyone cloning the repo can boot the project from scratch (`T1.1`).

### Slice B — `packages/shared` (Env Config & Structured Logger)
- **`packages/shared/src/env.ts`:** Loads `.env` and checks every setting with Zod at startup. If a variable like `DATABASE_URL` is missing, it prints the exact name and exits (`process.exit(1)`).
- **`packages/shared/src/logger.ts`:** Sets up a `pino` JSON logger + `AsyncLocalStorage` so every log line inside a request automatically includes `"requestId": "..."`.
- **`packages/shared/src/index.ts`:** Clean entry point exporting `loadEnv`, `getLogger`, `withRequestContext`, and the frozen `PRODUCT_FAMILIES` list (all 10 families).

### Slice C — `packages/db` (Drizzle Schema, Migration & Seed)
- **`packages/db/drizzle.config.ts`:** Tells Drizzle Kit where `schema.ts` lives, where to write `.sql` migrations (`./drizzle`), and how to connect to PostgreSQL.
- **`packages/db/src/schema.ts`:** Defines our first 3 tables using [[Drizzle ORM]]:
  - `catalog_items`: fixed SQL columns (`sku`, `family`, `hsn_code`, `gst_rate_bps`, `unit_price_paise` in [[Integer Paise]]) + flexible `specs` (`JSONB` with GIN index) + `embedding` (`vector(768)`).
  - `customers`: customer code, GSTIN, and 2-digit `state_code` (for Place of Supply GST rules).
  - `audit_events`: append-only log of who changed what, when, and under which `requestId`.
- **`packages/db/src/client.ts`:** Creates the PostgreSQL connection pool (`pg.Pool`, max 10 connections) and wraps it in Drizzle.
- **`packages/db/src/migrate.ts`:** Runs pending `.sql` migrations against PostgreSQL (`pnpm db:migrate`).
- **`packages/db/src/seed.ts`:** Inserts 60 clearly synthetic catalog items across all 10 families (including hard near-duplicates like `M20 x 150` vs `M24 x 150`) and 3 synthetic customers using `onConflictDoNothing`, so running it twice never duplicates rows (`T1.5`).

### Slice D — `apps/api` (Express Server & `/health`)
- **`apps/api/src/middleware/requestContext.ts`:** Generates/reads `x-request-id`, puts it into `AsyncLocalStorage`, and logs request start + completion duration.
- **`apps/api/src/routes/health.ts`:** Implements `GET /health` by running `SELECT 1` on PostgreSQL and `PING` on Redis with a 1.5-second timeout. Returns `200 OK` if both work, or `503 Degraded` if either is down—without crashing (`T1.3`).
- **`apps/api/src/index.ts`:** Validates `.env` first (`loadEnv()`), opens Postgres + Redis connections with safe error listeners, mounts middleware + `/health`, and handles clean shutdown on `Ctrl+C`.

---

## 2. Q&A Notes (Questions I Asked in Phase 0–1)

1. **Why not just build a web form so customers enter clean data instead of parsing messy PDFs/emails?**
   - *Answer:* Tunnel contractors send urgent Excel BOQs or site emails (`"Pls quote 500 anchor bolt..."`). Forcing them into a 10-field web form loses orders to competitors. Instead, we accept messy inputs, extract what's there, and only ask about the missing fields.
2. **How do Git, GitHub Issues, Branches, Commits, and Pull Requests fit together?**
   - *Answer:* `main` is your clean "final copy." An **Issue** is a To-Do sticky note. A **Branch** (`feat/phase-1-skeleton`) is a safe temporary copy where you work. `git add` + `git commit` seals a save-point snapshot. `git push` uploads it to GitHub. A **Pull Request (PR)** merges your branch into `main` and closes the Issue (`Closes #N`).
3. **Why keep `.env` separate from `.env.example`?**
   - *Answer:* `.env.example` is committed to Git with safe fake placeholders so teammates know *which* keys are needed. `.env` holds your real passwords/API keys and is listed in `.gitignore` so secrets never leak to GitHub.
4. **How do `loadRootEnvFile()`, `z.coerce.number()`, and `safeParse()` work in `env.ts`?**
   - *Answer:*
     - `loadRootEnvFile()` walks up parent folders from `apps/api` or `packages/db` to find the root `.env` file.
     - `z.coerce.number()` converts text from `.env` (like `"3001"`) into a real JS number (`3001`).
     - `safeParse()` checks all variables without throwing an ugly stack trace—letting us print a clean list of missing keys and call `process.exit(1)`.
5. **Why does Redis need `noeviction` and `AOF` (`appendonly yes`) for BullMQ?**
   - *Answer:* By default, Redis acts like a cache and deletes old keys when memory fills up. With BullMQ, deleting keys silently deletes customer RFQ jobs! `noeviction` refuses to drop jobs, and `AOF` saves every job to disk so queues survive Docker restarts.
