# RSMT Quote AI

An RFQ-to-Quote engine for tunnelling materials, industrial fasteners, and custom fabricated steel parts.

## Prerequisites
- **Node.js 24 LTS** (or >= 20)
- **pnpm** (`corepack enable` or `npm install -g pnpm`)
- **Docker Desktop** (for PostgreSQL + `pgvector` and Redis)

## Quick Start (Fresh Clone)

1. **Install dependencies:**
   ```bash
   pnpm install
   ```

2. **Create your local environment file:**
   ```bash
   cp .env.example .env
   ```
   *(Never commit `.env` — only `.env.example` is tracked in Git.)*

3. **Start PostgreSQL (`pgvector` + `pg_trgm`) and Redis (`noeviction`):**
   ```bash
   docker compose up -d
   ```
   Verify both containers are healthy:
   ```bash
   docker compose ps
   ```

4. **Run database migrations and seed the catalog (available after Phase 1C):**
   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```

5. **Start the API server (available after Phase 1D):**
   ```bash
   pnpm dev:api
   ```
   Check health: `curl http://localhost:3001/health`

## Workspace Layout
- `apps/api` — Express HTTP API
- `apps/worker` — BullMQ background job workers
- `apps/web` — React + Vite dashboard
- `packages/shared` — Zod schemas, env config loader, structured JSON logger
- `packages/db` — Drizzle ORM schema, migrations, and catalog seed
- `packages/core` — Pure business logic (units, conflict rules, integer-paise GST, state machine)
- `docs/` — Domain glossary, spec dictionary, state machine, architecture & phase reports
