---
tags: [rsmt-project, phase-1, architecture, decisions]
status: active
---

# Phase 1 — THINK FIRST Decisions

## 1. Monorepo vs Separate Repos
- **Options:**
  1. Single `pnpm` workspace monorepo (`apps/*` + `packages/*`)
  2. Separate Git repositories for API, worker, web, and a published npm package for shared schemas
- **Choice:** Option 1 — `pnpm` workspace monorepo.
- **Why:** `apps/api`, `apps/worker`, and `apps/web` all import the same Zod spec schemas, integer-paise helpers, and DB types from `packages/shared` and `packages/core`. In a monorepo, a schema change is one atomic PR with instant type-checking across all consumers—no npm-publish lag or version drift. We specifically use `pnpm` over `npm` workspaces because `pnpm` strictly isolates each package's dependencies (preventing "phantom dependency" bugs where `api` accidentally imports a library only `web` installed), enforces local `workspace:*` links so local packages never collide with `npmjs.com`, and saves disk space via a shared global store.
- **Cost:** Slightly more root config (`pnpm-workspace.yaml`, `tsconfig.base.json`, shared ESLint), and CI must build/lint affected workspaces.
- **Change my mind:** If separate teams owned `web` and `api` on independent release cycles with strict deployment isolation.

## 2. Drizzle vs Prisma vs Raw SQL
- **Options:**
  1. [[Drizzle ORM]] (`drizzle-orm` + `drizzle-kit`)
  2. Prisma ORM
  3. Raw SQL (`pg` only, hand-written `.sql` files)
- **Choice:** Option 1 — [[Drizzle ORM]].
- **Why:** We need native PostgreSQL [[pgvector]] (`vector(N)`) columns, [[pg_trgm]] / `tsvector` full-text indexes, and plain readable SQL migrations. Drizzle gives TypeScript type safety that mirrors SQL 1-to-1, supports `vector()` and HNSW/GIN indexes natively in schema code, and generates clean `.sql` migration files we can inspect in interviews. Prisma historically lags on `pgvector` index operators and hides SQL behind a heavy query engine binary; raw SQL loses compile-time type safety across 10+ tables.
- **Cost:** Smaller ecosystem than Prisma and we must enable Postgres extensions (`vector`, `pg_trgm`) via `init.sql` or custom migration.
- **Change my mind:** If we didn't need `pgvector`/`pg_trgm` and wanted Prisma's zero-config GUI Studio for a simple CRUD app.

## 3. Product Specs Storage: One Wide Table vs One Table per Family vs Hybrid (Common Columns + Validated JSONB)
- **Options:**
  1. **Typed common columns + validated `JSONB` column** (`sku`, `family`, `name`, `hsn_code`, `gst_rate_bps`, `unit_price_paise` as typed SQL columns + `specs JSONB` validated by family-specific Zod schemas in `packages/shared`)
  2. **One wide table** with 50+ nullable columns (`anchor_shape`, `rock_bolt_type`, `girder_height`, ...)
  3. **One table per family** (10 separate tables: `foundation_anchor_bolts`, `rock_bolts`, `lattice_girders`, ...)
- **Sample queries:**
  - *One wide table:*
    ```sql
    SELECT id, sku, unit_price_paise
    FROM catalog_items
    WHERE family = 'hex_bolt_nut_washer'
      AND diameter = 'M20' AND length_mm = 150 AND grade = '8.8';
    -- Problem: 45 other columns (girder_height, rock_bolt_type...) are NULL on every row.
    ```
  - *One table per family:*
    ```sql
    -- Must dynamically pick table or UNION 10 tables just to search by SKU or HSN!
    SELECT id, sku, unit_price_paise FROM hex_bolts WHERE diameter = 'M20'
    UNION ALL
    SELECT id, sku, unit_price_paise FROM foundation_anchor_bolts WHERE diameter = 'M20';
    ```
  - *Typed common columns + validated `JSONB` (our choice):*
    ```sql
    SELECT id, sku, unit_price_paise, specs
    FROM catalog_items
    WHERE family = 'hex_bolt_nut_washer'
      AND specs->>'diameter' = 'M20'
      AND (specs->>'length')::int = 150
      AND specs->>'grade' = '8.8';
    ```
- **Choice:** Option 3 — Typed common columns + Zod-validated `JSONB` (`specs`), backed by a GIN index on `specs`.
- **Why:** Pricing ([[Integer Paise]]), HSN, GST rate, SKU, and vector embeddings are common to *all* 10 families, so one table keeps catalog search, foreign keys, and `pgvector` indexes simple—while `JSONB` handles family-specific specs cleanly without 50 sparse NULL columns or 10-way `UNION`s.
- **Cost:** Filtering deep inside `JSONB` requires a GIN index and type casts (e.g. `(specs->>'length')::int`) instead of native SQL column constraints, so Zod validation in app code is mandatory.
- **Change my mind:** If we needed strict database-level foreign keys inside family-specific sub-attributes across millions of rows.

### Visual & Internal Deep Dive: `JSON` vs `[[JSONB]]`, GIN Indexes, and Where Rules Live
- **How `JSONB` works internally vs `JSON`:**
  - `JSON` saves the raw text string literally as typed (spaces, quotes, key order, even duplicate keys). There are no fixed-size slots, so every query must scan character-by-character ($O(N)$) and cannot use a GIN index.
  - `JSONB` (JSON Binary) parses the object **once on write** into **one contiguous byte block** (not scattered pointers in memory):
    - **Fixed 4-byte directory slots (`JEntry`):** Keys are sorted alphabetically and each slot is 4 bytes wide, so Postgres jumps to any slot `i` via `start + i * 4` and runs **Binary Search ($O(\log K)$)** to jump straight to the value's byte offset without reading other keys in between.
    - **Type tags & binary numbers:** Numbers are stored as compact binary numbers, whitespace is stripped, and duplicate keys are deduplicated. *(Trade-off: slightly more CPU on `INSERT`/`UPDATE` to parse once; dramatically faster reads/searches.)*
- **Why GIN Index is called "Inverted":**
  - Normal table (Forward): `Row #4 → { diameter: "M20", grade: "8.8" }`.
  - **GIN (Generalized Inverted Index)** flips the arrow (`Value → Rows`): `"diameter:M20" → [Row #4, Row #12]`, `"grade:8.8" → [Row #4, Row #8]`. Searching `diameter = M20 AND grade = 8.8` intersects those lists in microseconds without scanning all rows.

- **Visual: One `catalog_items` Table (Fixed Columns + `JSONB` Pocket):**

| `sku` (SQL) | `family` (SQL) | `hsn_code` (SQL) | `unit_price_paise` (SQL) | `specs` (`JSONB` — shape varies by `family`) |
| :--- | :--- | :--- | :--- | :--- |
| `FAB-M24-600` | `foundation_anchor_bolt` | `7318` | `45000` | `{"anchorShape": "L-type", "diameter": "M24", "totalLength": 600, "bendLength": 120}` |
| `LG-3B-130` | `lattice_girder` | `7308` | `320000` | `{"girderType": "3_bar", "height": 130, "chordBarDiameter": 25, "segmentLength": 3500}` |

- **Where Rules vs Data Live:**
  - **Code (`packages/shared` Zod + `packages/core`):** Shape rules (which fields each family needs), conflict rules, and GST math live in Git-versioned TypeScript code. **Zod** acts as a runtime security checkpoint validating data before it enters `JSONB`.
  - **PostgreSQL:** Business data (`unit_price_paise`, `hsn_code`, `customer_id`, `status`, `specs` `JSONB`, `embedding`).

## 4. Startup Behavior When an Environment Variable Is Missing
- **Options:**
  1. Fail-fast at startup: validate `process.env` with Zod in `packages/shared`, print the exact missing/invalid variable names, and `process.exit(1)`.
  2. Fall back to hardcoded defaults or fail lazily when a route is first hit.
- **Choice:** Option 1 — Fail-fast Zod validation at process boot.
- **Why:** If `DATABASE_URL` or `REDIS_URL` is missing, starting the HTTP server only to crash 10 minutes later on the first customer RFQ causes silent downtime and confusing stack traces. Exiting immediately with a clear error names the exact missing variable (tested in `T1.4`).
- **Cost:** Every developer must copy `.env.example` to `.env` before running the API or worker.
- **Change my mind:** Never — failing fast on missing config is standard production hygiene.

## 5. Redis Settings When Holding BullMQ Jobs (Not Just Cache)
- **Options:**
  1. `maxmemory-policy noeviction` + AOF persistence (`appendonly yes`)
  2. Default cache settings (`allkeys-lru` / `volatile-lru`, no persistence)
- **Choice:** Option 1 — `noeviction` + `appendonly yes`.
- **Why:** When Redis is a *cache*, evicting old keys is harmless (cache miss). When Redis holds **BullMQ job queues**, evicting keys silently deletes customer RFQ jobs, locks, or retry state—causing lost quotes! `noeviction` forces Redis to return an error instead of silently dropping queue data, and `appendonly yes` (AOF) ensures queued jobs survive a container restart.
- **Cost:** If Redis hits its memory limit, new writes fail until memory is freed or increased, and AOF uses slightly more disk I/O.
- **Change my mind:** Never for BullMQ — `noeviction` is explicitly required by BullMQ's official production guide.
