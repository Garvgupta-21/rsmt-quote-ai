# System Architecture

## 1. High-Level Data Flow

```text
Customer (PDF / Excel / Email)
        │
        ▼
┌───────────────────┐     HTTP/JSON      ┌──────────────────────────┐
│  apps/web         │ ◄────────────────► │  apps/api (Express)      │
│  (React + Vite)   │                    │  - Auth & Role Guards    │
└───────────────────┘                    │  - File Upload / Intake  │
                                         │  - Quote & PDF Endpoints │
                                         └────────────┬─────────────┘
                                                      │
                       ┌──────────────────────────────┼──────────────────────────────┐
                       ▼                              ▼                              ▼
        ┌──────────────────────────┐   ┌──────────────────────────┐   ┌──────────────────────────┐
        │ PostgreSQL               │   │ Redis + BullMQ           │   │ packages/core            │
        │ - pgvector (embeddings)  │   │ - rfq-parse queue        │   │ - Spec normalizer        │
        │ - pg_trgm (fuzzy SKU)    │   │ - catalog-match queue    │   │ - Conflict detector      │
        │ - ACID money & versions  │   │ - pdf-generate queue     │   │ - Integer-paise GST math │
        └──────────────▲───────────┘   └──────────────┬───────────┘   │ - State machine rules    │
                       │                              │               └──────────────▲─────────────┘
                       │                              ▼                              │
                       │               ┌──────────────────────────┐                  │
                       └──────────────►│  apps/worker (BullMQ)    │──────────────────┘
                                       │  - Idempotent jobs       │
                                       │  - PDF/Excel text parser │
                                       │  - Calls LLM Adapter     │
                                       └──────────────┬───────────┘
                                                      │
                                                      ▼
                                       ┌──────────────────────────┐
                                       │  LLM Adapter Interface   │
                                       │  (Gemini Free Tier impl) │
                                       └──────────────────────────┘
```

---

## 2. Components & Why Each Exists

| Component                               | Responsibility                                                                                                                                                                             | Why It Exists                                                                                                                             |
| :-------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| **`apps/web`** (React + Vite)           | Internal UI for `SALES`, `ENGINEER`, `MANAGER`, and `ADMIN`: upload RFQs, view `explicit`/`inferred`/`missing`/`conflicting` spec badges, send clarifications, confirm SKU matches, approve quotes. | Gives humans the control cockpit required by Rule #6 (human confirmation before quoting). |
| **`apps/api`** (Express)                | REST API: validates inputs with Zod, saves raw RFQs in Postgres, enqueues BullMQ jobs, enforces role permissions, serves versioned PDFs.                                                   | Keeps HTTP requests fast (<200ms) and separates user-facing auth/validation from slow background AI/PDF work.                             |
| **`apps/worker`** (BullMQ)              | Background job runner: parses PDF/Excel/email text, calls LLM adapter, runs `packages/core` rules, computes hybrid catalog rankings, renders PDFs.                                         | Handles slow I/O and Gemini free-tier rate limits with automatic retries and idempotency keys (Rule #5).                                  |
| **`packages/shared`**                   | Zod schemas, shared constants, error codes, and TypeScript/JSDoc types used across `api`, `worker`, and `web`.                                                                             | Single source of truth for API contracts and spec schemas so frontend and backend never drift.                                            |
| **`packages/core`**                     | Pure deterministic business logic: unit normalization (`cm -> mm`), conflict rules (`8.8` vs `SS304`), integer-paise GST math (`CGST+SGST` vs `IGST`), catalog ranking, state transitions. | Enforces Rule #2 & #3: zero LLM involvement in math, units, or status; 100% unit-testable without DB or network.                          |
| **`packages/db`**                       | Drizzle ORM schema, SQL migrations, and DB connection helpers for PostgreSQL.                                                                                                              | Keeps SQL schema, foreign keys, and migrations version-controlled and consistent between `api` and `worker`.                              |
| **PostgreSQL (`pgvector` + `pg_trgm`)** | Primary relational store + vector similarity + trigram fuzzy text search.                                                                                                                  | One ACID database holds transactional quote/money tables AND hybrid semantic+keyword catalog search without needing a separate vector DB. |
| **Redis + BullMQ**                      | Job queue with retries, backoff, and deduplication.                                                                                                                                        | Prevents HTTP timeouts and respects Gemini free-tier RPM/TPM limits.                                                                      |
| **LLM Adapter**                         | Thin swappable interface (`extractRfqLines`, `embedText`) backed by Gemini free tier.                                                                                                      | Keeps vendor SDK (`@google/genai`) isolated behind one boundary so switching providers later touches one file.                            |

---

## 3. Who Uses What (And Why Nobody Waits Synchronously)

- **Customer (Builder / Site Engineer):** Does **not** wait on `apps/web` for AI parsing, GST math, or manager approval. They simply email or send their PDF/Excel BOQ and go back to their site.
- **Internal Staff (`apps/web` — `SALES`, `ENGINEER`, `MANAGER`, `ADMIN`):** `apps/web` is our company's internal dashboard, protected by session cookies and RBAC permissions. Because `apps/api` saves uploaded RFQs in ~50ms and hands slow PDF parsing + Gemini free-tier API calls to `apps/worker` via Redis/BullMQ, `SALES` and `ENGINEER` can upload 10 customer RFQs in seconds without browser timeouts (`504`) or Gemini rate-limit crashes (`429`), then confirm specs, draft quotes, and get `MANAGER` approval.

> **Revision Note:** See [phase-1-qa.md](file:///Users/garvgupta/Downloads/Projects/rsmt-quote-ai/docs/side-quests/phase-1-qa.md) for a plain-English breakdown of how Gemini (stateless), `pgvector`, `pg_trgm` (with the `4/7 = 0.57` trigram math example), and `packages/core` work together.
