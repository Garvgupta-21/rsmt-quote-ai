---
tags: [rsmt-project, codebase-map, reference]
status: active
---

# RSMT Quote AI — Consolidated Codebase Map

> [!NOTE]
> The single living atlas of every config and source file in the repository, its key flags/functions, and who calls it. Updated at the end of every phase.

---

## 1. Root Configs
**Why this folder is separate:** Holds repo-wide rules (TypeScript strictness, ESLint, `.gitignore`, workspace links) in one place so all 6 apps/packages follow identical standards without copying config files.

| File | Purpose (Plain English) | Key Flags / Exports | Used By |
| :--- | :--- | :--- | :--- |
| `package.json` | Master script panel for the monorepo. | `build`, `lint`, `typecheck`, `db:generate`, `db:migrate`, `db:seed`, `db:seed:users` | `pnpm` CLI |
| `pnpm-workspace.yaml` | Declares which folders are linked workspace packages. | `apps/*`, `packages/*` | `pnpm` |
| `tsconfig.base.json` | Shared [[Strict TypeScript]] compiler rules. | `strict: true`, `noUncheckedIndexedAccess: true`, `Module: NodeNext` | All workspace `tsconfig.json` files |
| `eslint.config.mjs` | Shared code-quality linter ("spellcheck for code"). | Bans `any` (`no-explicit-any`) & unused vars (except `_`) | `pnpm lint` |
| `.gitignore` | Blocks secrets and build outputs from Git. | Ignores `.env`, `node_modules/`, `dist/` | Git |
| `.env.example` | Safe template of required environment variables (no real secrets). | `DATABASE_URL`, `REDIS_URL`, `LLM_PROVIDER`, `MAX_LLM_COST_PAISE_PER_RFQ`, `GEMINI_API_KEY`, `SESSION_TTL_HOURS`, `DEMO_*_PASSWORD`, `STORAGE_DIR`, `MAX_UPLOAD_MB` | Developers setting up `.env` |
| `README.md` | Fresh-clone quick-start guide (`T1.1`). | Docker, migrate, seed, API boot commands | Developers / reviewers |

---

## 2. `docker/`
**Why this folder is separate:** Isolates local infrastructure (PostgreSQL + `pgvector` + `pg_trgm` and `noeviction` Redis) from application code so any developer boots the exact same databases in one command.

| File | Purpose (Plain English) | Key Flags / Exports | Used By |
| :--- | :--- | :--- | :--- |
| `docker-compose.yml` | Runs local PostgreSQL 17 + Redis 7 in isolated containers. | Postgres `pgvector/pgvector:pg17` + healthcheck; Redis `--maxmemory-policy noeviction --appendonly yes` ([[BullMQ Idempotency]]) | `docker compose up -d` |
| `docker/postgres/init.sql` | Enables Postgres extensions on first container boot. | `CREATE EXTENSION vector` ([[pgvector]]), `pg_trgm` ([[pg_trgm]]) | Postgres entrypoint |

---

## 3. `packages/shared` (`@rsmt/shared`)
**Why this folder is separate:** Holds contracts, Zod env validation, logger, RBAC permission map, and storage/queue interfaces shared by `api`, `worker`, `db`, and `web`—so schemas never drift apart.

| File | Purpose (Plain English) | Key Functions / Exports | Called By |
| :--- | :--- | :--- | :--- |
| `src/env.ts` | Loads `.env` and validates settings at startup; exits (`1`) if missing. | `loadEnv()`, `findMonorepoRoot()`, `LLM_PROVIDER`, `MAX_LLM_COST_PAISE_PER_RFQ`, `STORAGE_DIR`, `MAX_UPLOAD_MB` | `apps/api`, `apps/worker`, `packages/db` |
| `src/logger.ts` | Structured JSON logger + `AsyncLocalStorage` `requestId` context. | `logger`, `getLogger()`, `withRequestContext()`, `getRequestId()` | `apps/api` middleware & routes |
| `src/rbac.ts` | Single central Role → Permissions map (`SALES`, `ENGINEER`, `MANAGER`, `ADMIN`). | `ROLES`, `PERMISSIONS`, `ROLE_PERMISSIONS`, `hasPermission()`, `isValidRole()` | `packages/core`, `apps/api` |
| `src/storage.ts` | Pluggable file storage interface + local disk implementation (blocks path traversal). | `StorageAdapter`, `LocalDiskStorageAdapter` (`save`, `read`, `exists`, `resolveSafePath`) | `apps/api` (`rfqs.ts`, `index.ts`) |
| `src/queue.ts` | Shared BullMQ queue names, IDs-only job payloads, and hyphenated `jobId` builders. | `PARSE_DOCUMENT_QUEUE`, `EXTRACT_SPECS_QUEUE`, `buildParseJobId()`, `buildExtractJobId()` | `apps/api` (`queue.ts`), `apps/worker` |
| `src/extraction.ts` | Evidence-first Zod contract (`evidence_quote` → `reason` → `raw_value` → `status`) for LLM output. | `SPEC_STATUSES`, `extractedSpecFieldSchema`, `extractedLineSchema`, `extractionResponseSchema` | `apps/worker`, `packages/core` |
| `src/clarification.ts` | Issue codes, severities, line statuses, and Runtime Prompt B ambiguity Zod schema. | `ISSUE_CODES`, `LINE_STATUSES`, `ambiguityResponseSchema` | `packages/core`, `apps/worker`, `apps/api` |
| `src/index.ts` | Barrel export + frozen list of 10 product families. | `PRODUCT_FAMILIES`, re-exports `env`, `logger`, `rbac`, `storage`, `queue`, `extraction` | `packages/db`, `packages/core`, `apps/api`, `apps/worker` |

---

## 4. `packages/db` (`@rsmt/db`)
**Why this folder is separate:** Owns the PostgreSQL schema, SQL migrations, connection pool, Argon2id password helper, and seed scripts—keeping SQL/Drizzle details out of `apps/api` routes and `packages/core`.

| File | Purpose (Plain English) | Key Functions / Tables | Called By |
| :--- | :--- | :--- | :--- |
| `drizzle.config.ts` | Drizzle Kit configuration pointing to `schema.ts` & `./drizzle`. | `dialect: "postgresql"`, `schema: "./src/schema.ts"` | `pnpm db:generate` |
| `src/schema.ts` | [[Drizzle ORM]] SQL table definitions. | `catalogItems`, `customers`, `auditEvents`, `users`, `sessions`, `rfqs`, `rfqDocuments`, `documentBlocks`, `rfqLines`, `lineSpecs` (`previousValues`), `llmCalls`, `specIssues`, `clarifications` | `apps/api`, `apps/worker`, `migrate.ts` |
| `src/client.ts` | Creates `pg.Pool` (max 10) and Drizzle DB instance. | `createDbPool()`, `createDb()` | `apps/api`, `migrate.ts`, `seed*.ts` |
| `src/password.ts` | [[Argon2id]] password hashing & verification (kept out of `shared` for browser safety). | `hashPassword()` (64 MiB), `verifyPassword()` | `seed-users.ts`, `apps/api` (`auth.ts`) |
| `src/migrate.ts` | Applies `.sql` files from `drizzle/` to PostgreSQL. | `runMigrations()` | `pnpm db:migrate` |
| `src/seed.ts` | Idempotent 60-item catalog + 3-customer seed (`onConflictDoNothing`). | `seed()` | `pnpm db:seed` |
| `src/seed-users.ts` | Idempotent 4-role demo user seed reading passwords from `.env`. | `seedUsers()` | `pnpm db:seed:users` |
| `drizzle/0000_*.sql`–`0004_*.sql` | Generated PostgreSQL migration files. | `0000`: catalog/customers/audit; `0001`: `users`/`sessions`; `0002`: `rfqs`/`documents`/`blocks`; `0003`: `rfq_lines`/`line_specs`/`llm_calls`; `0004`: `spec_issues`/`clarifications` | `migrate.ts` |

---

## 5. `packages/core` (`@rsmt/core`)
**Why this folder is separate:** Contains pure deterministic business logic (authorization rules, unit math, GST, ranking) with **zero** Express, DB, or LLM imports—making critical rules 100% predictable and unit-testable.

| File | Purpose (Plain English) | Key Functions / Exports | Called By |
| :--- | :--- | :--- | :--- |
| `src/rbac.ts` | Pure business rules for authorization (zero Express/DB imports). | `canApprove(user, quote)` — checks `quote:approve` AND `user.id !== quote.createdByUserId` ([[Record-Level Rule]]) | Phase 5 quote approval service |
| `src/normalizer.ts` | Pure unit & spec normalizer (`"2 dozen"` → `24 pcs`, `"3 mtr"` → `3000 mm`, `"1.5 MT"` → `1500 kg`, `"M20x150"`). | `normalizeSpecValue()`, `parseCombinedDimension()` | `packages/core` (`evidence.ts`) |
| `src/evidence.ts` | Verifies every `evidence_quote` literally appears in `block_id`, drops ungrounded specs, and flags `8.8`+`SS304` conflicts. | `verifyEvidenceQuote()`, `verifyAndEvaluateLine()`, `normalizeWhitespace()` | `apps/worker` (Phase 4D) |
| `src/reconcile.ts` | Splits large Excel sheets into 25-row batches (keeping headers) and checks `rowsIn === linesOut`. | `chunkBlocksForExtraction()`, `reconcileRowCount()` | `apps/worker` (Phase 4D) |
| `src/specDictionary.ts` | Data-driven Phase 0 Spec Dictionary for all 10 product families (required fields, bounds, options, whyMatters). | `SPEC_DICTIONARY` | `ruleEngine.ts` |
| `src/ruleEngine.ts` | Deterministic rule engine checking `MISSING_FIELD`, `VAGUE_PRODUCT`, `CONFLICT`, `UNIT_UNCLEAR`, `OUT_OF_RANGE`. | `evaluateLineRules()` → `READY` / `NEEDS_CLARIFICATION` / `NEEDS_ENGINEER` | `apps/worker` (`extractWorker.ts`) |
| `src/clarificationDraft.ts` | Formats open blockers into one grouped, numbered, multiple-choice email draft. | `buildClarificationDraft()` | `apps/worker` (`extractWorker.ts`) |
| `src/index.ts` | Barrel export for `@rsmt/core`. | Re-exports `rbac`, `normalizer`, `evidence`, `reconcile` | `apps/api`, `apps/worker` |

---

## 6. `apps/api` (`@rsmt/api`)
**Why this folder is separate:** The fast HTTP front counter (<200ms responses): handles cookies, RBAC, file validation, and `202` uploads without blocking on slow PDF parsing or AI calls.

| File                               | Purpose (Plain English)                                                                                           | Key Functions / Routes                                                                                                                | Called By                                              |
| :--------------------------------- | :---------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------- |
| `src/index.ts`                     | API entry point: loads env, connects Postgres/Redis/Storage/Queue/Sweeper, mounts routes, enforces startup guard. | `loadEnv()`, `LocalDiskStorageAdapter`, `createParseQueue()`, `startUploadedSweeper()`, `assertAllRoutesProtected(app)`, `shutdown()` | `pnpm dev:api` / `node dist/index.js`                  |
| `src/middleware/requestContext.ts` | Assigns `x-request-id` and wraps each request in `AsyncLocalStorage`.                                             | `requestContextMiddleware()`                                                                                                          | `apps/api/src/index.ts`                                |
| `src/middleware/auth.ts`           | Cookie session auth, permission guard, and boot-time default-deny check.                                          | `authenticate(db)`, `createRequirePermission(db)`, `publicRoute()`, `assertAllRoutesProtected(app)`                                   | All routes & `index.ts`                                |
| `src/services/audit.ts`            | Writes security/workflow events to `audit_events` with active `requestId`.                                        | `recordAuditEvent(db, input)`                                                                                                         | `auth.ts`, `admin.ts`, `rfqs.ts`, `middleware/auth.ts` |
| `src/services/fileSniff.ts`        | Content-based file validation using magic bytes (never trusts extensions).                                        | `sniffUploadedFile(buffer, filename)` — allows PDF, `.xlsx`, `.eml`; blocks `.xls` & spoofed `.txt` (`T3.4`)                          | `routes/rfqs.ts`                                       |
| `src/services/queue.ts`            | BullMQ producer + 1.5s timeout enqueue + `UPLOADED` sweeper for Redis outages.                                    | `createParseQueue()`, `enqueueParseDocument()`, `startUploadedSweeper()` (`T3.7`)                                                     | `routes/rfqs.ts`, `index.ts`                           |
| `src/routes/health.ts`             | Real dependency health check with 1.5s timeouts (`200` or `503`).                                                 | `GET /health` (`publicRoute`)                                                                                                         | Load balancers / `T1.2`, `T1.3`                        |
| `src/routes/auth.ts`               | Session login (rate-limited, `HttpOnly` cookie), logout, and current-user profile.                                | `POST /auth/login` (`loginLimiter`), `POST /auth/logout`, `GET /auth/me`                                                              | Clients / `T2.1`, `T2.6`                               |
| `src/routes/rfqs.ts`               | Multipart upload (`202`), SHA-256 duplicate check, polling, blocks, extracted lines, Engineer corrections, clarifications, and assumptions. | `POST /rfqs`, `GET /rfqs/:id`, `GET /rfqs/:id/lines`, `GET /rfqs/:id/clarifications`, `PATCH .../clarifications/:clarId`, `POST .../assumptions` | Clients / `T3.1`–`T5.7`                                |
| `src/routes/admin.ts`              | Admin audit viewer, live user role updater, and failed BullMQ job retry.                                          | `GET /admin/audit-events`, `PATCH /admin/users/:id/role`, `GET /admin/jobs/failed`, `POST /admin/jobs/:id/retry`                      | Admin / Manager / `T2.2`–`T2.4`                        |

---

## 7. `apps/worker` (`@rsmt/worker`)
**Why this folder is separate:** The background kitchen (`BullMQ` consumer): runs slow/retryable work (PDF/Excel/email parsing, and later LLM/PDF generation) separately so heavy jobs never freeze or crash the API server.

| File | Purpose (Plain English) | Key Functions / Exports | Called By |
| :--- | :--- | :--- | :--- |
| `src/index.ts` | BullMQ `parse-document` consumer with `requestId` logs, atomic `DELETE+INSERT` transaction, child `.eml` attachment spawning, and graceful shutdown. | `processParseJob()`, `worker.on("stalled")`, `worker.on("failed")`, `shutdown()` | `pnpm dev:worker` |
| `src/parsers/types.ts` | Common `{ blockId, kind, text, location }` types + `PermanentParseError`. | `ParsedBlock`, `ParseResult`, `PermanentParseError` | All parsers & `worker/src/index.ts` |
| `src/parsers/pdf.ts` | Page-by-page PDF text extractor; detects encrypted PDFs & low-text `NEEDS_OCR` pages. | `parsePdfBuffer()` (`pdfjs-dist`) | `parsers/index.ts` |
| `src/parsers/excel.ts` | Multi-sheet `.xlsx` parser; expands merged cells, detects non-row-1 headers, tracks `{ sheet, row, cell }`. | `parseExcelBuffer()` (`exceljs`) | `parsers/index.ts` |
| `src/parsers/email.ts` | `.eml` parser separating fresh body from quoted replies and extracting attachments. | `parseEmailBuffer()`, `splitEmailReply()` (`mailparser`) | `parsers/index.ts` |
| `src/parsers/index.ts` | Dispatches by validated `mimeType` to PDF, `.xlsx`, or `.eml` parser. | `parseDocumentBuffer()` | `apps/worker/src/index.ts` |
| `src/llm/adapter.ts` | Universal `LlmAdapter` interface standardizing input, JSON output, tokens, latency, and `costPaise`. | `LlmAdapter`, `LlmExtractInput`, `LlmExtractResult` | `gemini.ts`, `fake.ts`, `llm/index.ts` |
| `src/llm/gemini.ts` | Real Gemini provider using `@google/genai` with `responseMimeType: "application/json"`, `<untrusted_rfq_blocks>`, and `usageMetadata` cost tracking. | `GeminiLlmAdapter` | `llm/index.ts` |
| `src/llm/fake.ts` | Zero-cost offline provider returning deterministic recorded answers (plus `FAKE_HALLUCINATION_TEST` hook for `T4.6`). | `FakeLlmAdapter` | `llm/index.ts` |
| `src/llm/index.ts` | Factory picking `Fake` or `Gemini` from `env.LLM_PROVIDER` and loading versioned prompt files. | `createLlmAdapter()`, `loadPromptTemplate()` | `extractWorker.ts` |
| `src/extractWorker.ts` | BullMQ `extract-specs` worker: cost cap, 1 validation retry, evidence check, normalizer, row reconciliation, `llm_calls` logging. | `startExtractWorker()`, `getRfqSpendPaise()` | `apps/worker/src/index.ts` |

---

## 8. `prompts/`
**Why this folder is separate:** Stores versioned AI system prompts (`extract-specs.v1.md`) as plain markdown outside TypeScript code so prompt changes are diffable in Git and logged by version in `llm_calls`.

| File | Purpose (Plain English) | Key Rules | Called By |
| :--- | :--- | :--- | :--- |
| `extract-specs.v1.md` | Version 1 spec-extraction prompt with `<untrusted_rfq_blocks>` isolation. | Evidence-first field order; never invent missing specs | `loadPromptTemplate("v1")` |
| `clarify-ambiguity.v1.md` | Runtime Prompt B for unsettled vague lines (e.g., `"200 beam forming support"`). | Proposes 2+ candidate interpretations with `evidence_quote` | `runAmbiguityCheckIfNeeded()` |

---

## 8. `prompts/`
**Why this folder is separate:** Keeps AI system prompts as plain, versioned markdown files (`v1`, `v2`) outside TypeScript code so prompt changes are easy to diff in Git and track in `llm_calls.prompt_version`.

| File | Purpose (Plain English) | Key Rules / Exports | Called By |
| :--- | :--- | :--- | :--- |
| `extract-specs.v1.md` | Version `v1` extraction instructions for the LLM. | Wraps customer data in `<untrusted_rfq_blocks>`, forbids guessing, enforces `evidence_quote → block_id → reason → raw_value → status` order | `loadPromptTemplate("v1")` in `apps/worker` |
