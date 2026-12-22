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

---

## 3. Root Files, Config Wiring & `pnpm` Commands (Q&A)

1. **How do `pnpm-workspace.yaml`, `package.json`, `pnpm-lock.yaml`, and `node_modules/` differ?**
   - **`pnpm-workspace.yaml` (The House Map):** Does *not* list libraries. Its `apps/*` and `packages/*` wildcards tell `pnpm` which folders belong to this monorepo so they can link to each other locally (`workspace:*`).
   - **`package.json` (The Shopping List):** Lists the libraries you want (often with flexible versions like `"^4.21.2"`, meaning `4.21.2` or newer `4.x`) and command shortcuts (`pnpm build`, `pnpm lint`).
   - **`pnpm-lock.yaml` (The Exact Grocery Receipt):** Auto-generated by `pnpm install`. Records the *exact* downloaded version of every library and sub-library so every laptop installs identical code.
   - **`node_modules/` (The Groceries in the Fridge):** The actual downloaded code on disk, recreated by `pnpm install` and ignored by `.gitignore`.

2. **Isn't TypeScript strict by default? Why do we need `tsconfig.base.json`?**
   - *Answer:* No—TypeScript is forgiving by default so old JS projects can migrate slowly. `tsconfig.base.json` turns on `"strict": true` and `"noUncheckedIndexedAccess": true` (forcing `undefined` checks on array indexing like `items[0]`).

3. **How do `tsconfig.base.json` and `eslint.config.mjs` apply to our `.ts` files without `import`?**
   - *Answer:* You never `import` config files in `.ts` code; the tools read them when checking:
     - Each package's `tsconfig.json` has `"extends": "../../tsconfig.base.json"`, which `tsc` reads during `pnpm build` / `pnpm typecheck`.
     - Running `pnpm lint` (`eslint .`) automatically reads `eslint.config.mjs` at the root and checks every `.ts` file across all workspaces (ignoring `dist/` and `node_modules/`).

4. **What is the difference between `pnpm typecheck`, `pnpm build`, and `pnpm lint`?**
   - **`pnpm typecheck` (`tsc --noEmit`):** Checks all TypeScript types for bugs without generating any output files.
   - **`pnpm build` (`tsc`):** Checks types **and** compiles `.ts` files into runnable `.js` files inside each package's `dist/` folder.
   - **`pnpm lint` (`eslint .`):** Checks code cleanliness and team rules (e.g., unused variables, banning `: any`).

---

## 4. `packages/shared`, TypeScript `type`, and `dist/` Files (Q&A)

1. **Why does `packages/shared/package.json` point `"exports"` to `dist/index.js` instead of `src/index.ts`?**
   - *Answer:* Node.js cannot execute `.ts` files directly—it only runs plain JavaScript (`.js`). When `pnpm build` runs, `tsc` compiles `src/*.ts` into `dist/*.js`. When `apps/api` imports `@rsmt/shared`, Node.js reads `"default": "./dist/index.js"` in `package.json` and enters `dist/index.js`, which forwards `loadEnv` to `dist/env.js` and `getLogger` to `dist/logger.js`.
2. **Why do we have `src/index.ts` as a single entry file?**
   - *Answer:* `index.ts` acts as the single front door for `@rsmt/shared` (re-exporting `loadEnv` from `env.js`, `getLogger` from `logger.js`, and `PRODUCT_FAMILIES`). That way `apps/api` only imports `"@rsmt/shared"` without knowing or depending on internal file names inside `src/`.
3. **What is the TypeScript `type` keyword, and why do `dist/*.d.ts` files exist?**
   - *Answer:* In TypeScript, `type` (and `interface`) defines shape rules checked before runtime—for example, `type Env = { PORT: number; DATABASE_URL: string; ... }` or `type ProductFamily = "foundation_anchor_bolt" | "rock_bolt" | ...`. JavaScript does not have a `type` keyword, so `tsc` strips all types out of `dist/*.js` and saves just those type signatures into `dist/*.d.ts` (zero implementation code).
4. **If Node.js runs `.js`, why does TypeScript need `.d.ts`?**
   - *Answer:* TypeScript is your bug-catcher *before* Node.js runs. When `apps/api` writes `app.listen(env.PRTO)` (a typo) or `env.PORT.toUpperCase()`, `tsc` reads `packages/shared/dist/index.d.ts` (via `"types"` in `package.json`) and catches the bug immediately during coding/`pnpm typecheck` instead of letting Node.js crash in production.
5. **What is `.d.ts.map` (and `.js.map`) in `dist/`?**
   - *Answer:* Because `tsconfig.base.json` sets `"declarationMap": true` and `"sourceMap": true`, `tsc` writes coordinate maps alongside the compiled files. `.d.ts.map` lets **Cmd + Click** in VS Code jump from `apps/api` straight to `packages/shared/src/env.ts` instead of stopping at `dist/env.d.ts`, and `.js.map` maps runtime error stack traces back to `.ts` line numbers.
