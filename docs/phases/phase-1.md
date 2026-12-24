---
tags: [rsmt-project, phase-1, report, infrastructure]
status: active
---

# Phase 1 Report — Running Monorepo Skeleton, DB, Redis & `/health`

> [!NOTE]
> For architecture trade-offs, see [[phase-1|Phase 1 Decisions]]. For side-quest Q&As (Redis, `AsyncLocalStorage`, `JSONB`, hybrid search), see [[phase-1-qa]].

---

## 1. In Plain Words
Phase 1 builds the runnable foundation of RSMT Quote AI: a `pnpm` TypeScript monorepo, Dockerized PostgreSQL (`pgvector` + `pg_trgm`) and Redis (`noeviction` + `AOF`), fail-fast environment config, `requestId` JSON logging, our first 3 database tables with 60 seeded catalog items, and a real `GET /health` check.
- **Who benefits:** Every future phase (`apps/worker`, LLM extraction, catalog matching, quote PDFs) builds on this tested foundation without worrying about missing env vars, silent Redis job loss, or float-money columns.

---

## 2. Pipeline (Phase 1 Startup & `/health` Flow)
```text
Process Boot (apps/api/src/index.ts)
  └─► loadEnv() (packages/shared/src/env.ts) ──► missing var? ─► exit(1)
  └─► createDbPool() + new Redis() (error listeners attached)
  └─► Express HTTP Server
        └─► requestContextMiddleware (apps/api/src/middleware/requestContext.ts)
              └─► binds requestId in AsyncLocalStorage (packages/shared/src/logger.ts)
              └─► GET /health (apps/api/src/routes/health.ts)
                    ├─► pool.query("SELECT 1") [1.5s timeout]
                    └─► redis.ping()           [1.5s timeout]
                    └─► 200 { status: "ok" } OR 503 { status: "degraded" }
```

---

## 3. File by File

| File | What it does (Plain English) | Why its own file | Alternative rejected | Calls / Called by | What breaks if deleted |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `package.json` / `pnpm-workspace.yaml` | Master script panel (`build`, `lint`, `db:migrate`, `db:seed`) and workspace map (`apps/*`, `packages/*`). | Single command runner linking internal folders without publishing to npm. | Separate `npm` scripts per folder. | Used by `pnpm` CLI. | Monorepo links break. |
| `tsconfig.base.json` / `eslint.config.mjs` | Strict TypeScript rulebook (`noUncheckedIndexedAccess`) + ESLint ("spellcheck for code", bans `any`). | Consistent safety rules everywhere. | Per-package copy-pasted configs. | Extended by all `tsconfig.json`. | Type errors & `any` creep in. |
| `.gitignore` / `.env.example` / `README.md` | Blocks secrets (`.env`) & `node_modules/` from Git; documents required env keys and fresh-clone setup (`T1.1`). | Keeps secrets safe and onboarding repeatable. | Undocumented setup / committing `.env`. | Used by Git and developers. | Secrets leak or fresh clone fails. |
| `docker-compose.yml` / `docker/postgres/init.sql` | Starts Postgres (`pgvector:pg17`, enabling `vector` + `pg_trgm`) and Redis (`noeviction`, `AOF`) with named volumes. | Reproducible local infra in 1 command. | Installing Postgres/Redis via Homebrew. | Used by `docker compose up`. | No DB or Redis locally. |
| `packages/shared/src/env.ts` | Walks up folders to load `.env`, validates with Zod (`z.coerce.number()`), and exits (`process.exit(1)`) on missing vars. | Fail-fast config at boot (`T1.4`). | Reading `process.env` everywhere. | Called by `api`, `migrate`, `seed`. | Silent `undefined` crashes later. |
| `packages/shared/src/logger.ts` | `pino` JSON logger + `AsyncLocalStorage` ("invisible backpack") carrying `requestId` across async logs. | Correlates all logs per request. | `console.log` with no `requestId`. | Called by `requestContext`, `health`. | Logs from concurrent RFQs mix. |
| `packages/shared/src/index.ts` | Barrel export for `loadEnv`, `getLogger`, `withRequestContext`, and frozen `PRODUCT_FAMILIES` list (10 families). | One shared contract across apps. | Duplicating family names in each app. | Imported by `db`, `api`, `worker`. | Family name typos across apps. |
| `packages/db/src/schema.ts` | [[Drizzle ORM]] tables: `catalog_items` (fixed columns + `specs` `JSONB` with GIN index + `vector(768)`), `customers`, `audit_events`. | Single typed SQL schema. | Hand-written SQL strings. | Used by `drizzle-kit`, `seed`, `api`. | No DB tables or types. |
| `packages/db/src/client.ts` / `migrate.ts` / `seed.ts` | `pg.Pool` (max 10), SQL migration runner, and idempotent 60-item catalog seed (`onConflictDoNothing`, near-duplicates included). | Repeatable DB setup (`T1.5`). | Manual SQL inserts in pgAdmin. | Run via `pnpm db:migrate` / `db:seed`. | Empty catalog; duplicate rows. |
| `apps/api/src/index.ts` / `requestContext.ts` | Validates env first, connects Postgres + Redis (with `redis.on("error")` guard), binds `x-request-id` per request. | Keeps Node alive if Redis drops (`T1.3`). | Unhandled Redis events crashing Node. | Entry point for API server. | API crashes on Redis restart. |
| `apps/api/src/routes/health.ts` | `GET /health` checking `SELECT 1` + `redis.ping()` with 1.5s timeouts (`200` ok or `503` degraded). | Proves real dependency health (`T1.2`/`T1.3`). | Returning static `{ ok: true }`. | Mounted in `apps/api/src/index.ts`. | API looks healthy when DB is dead. |

### Root Scripts Explained (`pnpm build`, `pnpm lint`, `pnpm typecheck`)
- **`pnpm build`:** Compiles all TypeScript (`.ts`) files into runnable JavaScript (`.js`) + type definitions (`.d.ts`) inside each package's `dist/` folder so `apps/api` and Node.js can execute them.
- **`pnpm lint`:** Runs ESLint ("spellcheck for code") across the repo to catch unused variables, bad patterns, and banned `any` types.
- **`pnpm typecheck`:** Runs TypeScript's type checker (`tsc --noEmit`) without writing `dist/` files—fast safety check that every function call and data type matches across workspaces.

### Key Functions Walked Through
1. **`loadEnv()` (`packages/shared/src/env.ts`):** Walks up directories to load `.env`, runs `envSchema.safeParse(process.env)`, and if any variable is missing, prints each failing key and calls `process.exit(1)`.
2. **`requestContextMiddleware()` (`apps/api/src/middleware/requestContext.ts`):** Reads or generates `x-request-id`, sets it on the response header, and wraps `next()` inside `withRequestContext({ requestId }, ...)` so every downstream `getLogger()` call automatically includes `requestId`.
3. **`createHealthRouter()` (`apps/api/src/routes/health.ts`):** Races `pool.query("SELECT 1")` and `redis.ping()` against 1500ms timeouts; catches errors without throwing so Redis going down returns HTTP `503` instead of crashing Node.

---

## 4. One Real Trace (`GET /health` with Redis Down)
1. Client sends `GET /health`.
2. `requestContextMiddleware` generates `requestId: "a1b2..."` and enters `AsyncLocalStorage`.
3. `health.ts` runs `SELECT 1` → succeeds (`postgres: "ok"`).
4. `health.ts` runs `redis.ping()` → fails/times out at 1500ms → caught, logged with `requestId: "a1b2..."`, `redis: "down"`.
5. API responds `HTTP 503` with `{"status":"degraded","checks":{"postgres":"ok","redis":"down"}}` and stays alive.

---

## 5. Failure Table

| What can go wrong | What the system does | Where you see it |
| :--- | :--- | :--- |
| `.env` is missing `DATABASE_URL` or `REDIS_URL`. | `loadEnv()` prints the exact missing key and exits with code `1`. | Terminal stderr on startup (`T1.4`). |
| Redis container stops while API is running. | `redis.on("error")` prevents crash; `/health` returns `503` in <= 1.5s. | `GET /health` JSON + API Pino warning log (`T1.3`). |
| `pnpm db:seed` is run twice. | `onConflictDoNothing` skips existing `sku` / `code` rows; count stays `60`. | `catalogItemsTotal: 60` in seed log (`T1.5`). |

---

## 6. My Test Sheet (Ready for You to Test)

- **T1.1 (Fresh start via README):**
  ```bash
  cp .env.example .env
  docker compose up -d
  docker compose ps
  pnpm db:migrate
  pnpm db:seed
  pnpm dev:api
  ```
  - **Expected:** Both `rsmt-postgres` and `rsmt-redis` show `(healthy)`, migration applies 3 tables, seed logs `catalogItemsTotal: 60, customersTotal: 3`, and API logs `"API server listening"`.
- **T1.2 (`GET /health` healthy):**
  ```bash
  curl -i http://localhost:3001/health
  ```
  - **Expected:** `HTTP/1.1 200 OK` and `{"status":"ok","checks":{"postgres":"ok","redis":"ok"},...}`.
- **T1.3 (Stop Redis, API stays up):**
  ```bash
  docker compose stop redis
  curl -i http://localhost:3001/health
  docker compose start redis
  ```
  - **Expected:** `HTTP/1.1 503 Service Unavailable` with `{"status":"degraded","checks":{"postgres":"ok","redis":"down"}}`. API terminal logs a warning and does **not** crash.
- **T1.4 (Missing env var fails fast):**
  Temporarily remove or comment out `REDIS_URL=` in `.env`, run `pnpm dev:api` (then restore `.env`).
  - **Expected:** Process exits immediately and prints `- REDIS_URL: ...`.
- **T1.5 (Idempotent seed):**
  Run `pnpm db:seed` twice in a row.
  - **Expected:** Both runs log `catalogItemsTotal: 60, customersTotal: 3`.
- **T1.6 (Inspect 5 catalog rows):**
  ```bash
  docker exec -it rsmt-postgres psql -U rsmt -d rsmt_quote_ai -c "SELECT sku, family, hsn_code, gst_rate_bps, unit_price_paise, specs FROM catalog_items LIMIT 5;"
  ```
  - **Expected:** 5 rows printed; you can explain every column (`gst_rate_bps = 1800` -> 18%, `unit_price_paise` -> integer paise, `specs` -> JSONB).
- **Break it on purpose:** Stop `postgres` (`docker compose stop postgres`) and call `GET /health` → verify `503` with `postgres: "down"`, then `docker compose start postgres`.

---

## 7. Five Interview Questions (With Strong Answers)

1. **Why use `common SQL columns + JSONB` instead of 10 separate product tables?**
   *Answer:* Common commercial attributes (`sku`, `hsn_code`, `unit_price_paise`, `embedding`) live in one table so hybrid search and foreign keys stay simple, while family-specific specs (`bendLength`, `girderType`) live in a GIN-indexed `JSONB` column validated by Zod.
2. **Why store `gst_rate_bps` (1800) and `unit_price_paise` (24500) as integers?**
   *Answer:* Avoids IEEE-754 floating-point rounding drift (`0.1 + 0.2 !== 0.3`). Basis points and paise keep all tax and money math exact.
3. **Why did you configure Redis with `--maxmemory-policy noeviction` and `--appendonly yes`?**
   *Answer:* Redis holds BullMQ job queues, not disposable cache. `noeviction` stops Redis from silently deleting queued jobs when RAM fills up, and AOF persists jobs to disk across restarts.
4. **How does `requestId` reach every log without passing it to every function?**
   *Answer:* Node's `AsyncLocalStorage` binds `{ requestId }` at the Express middleware boundary; any downstream function calls `getLogger()`, which creates a Pino child logger from that async store.
5. **What happens if Redis crashes while your Express API is running?**
   *Answer:* An attached `redis.on("error")` handler prevents an unhandled EventEmitter crash, and `/health` uses bounded 1.5s timeouts to return `503 degraded` instead of hanging.

---

## 8. Honest Limits
- `apps/worker`, `apps/web`, and `packages/core` are still empty workspaces (built in Phases 2–6).
- `catalog_items.embedding` is `NULL` for all 60 items until Phase 4 adds Gemini embeddings.
- No authentication, RFQ upload, or LLM calls exist yet.

---

## 9. Suggested Git Commit & PR
- **Branch:** `feat/phase-1-skeleton`
- **Commit (Slice D):** `feat(api): add Express server with requestId middleware, GET /health, and Phase 1 docs`
- **PR:** Open PR `feat/phase-1-skeleton` → `main` (`Closes #<slice-issues>`) after running `T1.1`–`T1.6`.

---

## 10. Obsidian Interview Card
- **Elevator Pitch:** In Phase 1, we built a strict TypeScript `pnpm` monorepo backed by Dockerized PostgreSQL (`pgvector` + `pg_trgm`) and `noeviction` Redis, fail-fast Zod config, `AsyncLocalStorage` `requestId` logging, an idempotent 60-item catalog seed, and a real `/health` endpoint.
- **Trade-off 1 (Common SQL columns + `JSONB` vs 10 tables):** Chose one `catalog_items` table with `JSONB` + GIN index so search and pricing stay unified, accepting app-level Zod validation for family-specific fields.
- **Trade-off 2 (`noeviction` + AOF vs default Redis):** Chose `noeviction` + AOF persistence so BullMQ jobs are never silently evicted or lost on restart, accepting slightly higher disk I/O and hard errors if RAM hits maxmemory.
- **Bug / Failure Mode Debugged:** *(To fill in after running T1.3 — e.g., verifying `redis.on("error")` + 1.5s timeout prevents Node from crashing when Redis stops.)*
