---
tags: [rsmt-project, phase-3, queues, parsers, decisions]
status: active
---

# Phase 3 — THINK FIRST Decisions

## 1. Parsing Inside the HTTP Request vs Async Background Worker
- **Options:**
  1. Save file + DB row, enqueue a BullMQ job, and return `202 Accepted` immediately; parse in `apps/worker`
  2. Parse the PDF/Excel/email synchronously inside `POST /rfqs` before responding
- **Choice:** Option 1 — async `202 Accepted` + `apps/worker`.
- **Why:** Consider a **40-page scanned PDF**: extracting pages, running OCR (or a vision model in later phases), and writing hundreds of blocks takes 30–120 seconds. Inside an HTTP request, the browser/proxy hits a 30s timeout, the user clicks "Upload" again (creating duplicate work), and a single slow PDF ties up Express event-loop/memory until the API crashes or drops other users' requests.
- **Cost:** The frontend must poll `GET /rfqs/:id` (or use SSE/WebSockets later) to see `UPLOADED -> PARSING -> PARSED`.
- **Change my mind:** Only if files were guaranteed to be <50 KB plain text finishing in under 50ms.

## 2. BullMQ At-Least-Once Processing: Worker Dies After DB Write Before Redis Ack
- **Options:**
  1. **Transactional replace (`DELETE` old blocks + `INSERT` new blocks in one PostgreSQL transaction)** + deterministic `jobId` (`parse-<docId>-v<ver>`)
  2. Plain `INSERT` of blocks without deleting previous attempts
- **Choice:** Option 1 — transactional delete-and-reinsert ([[BullMQ Idempotency]]).
- **Why:** BullMQ guarantees *at-least-once* delivery: if a worker finishes inserting 40 blocks into PostgreSQL and crashes (`kill -9`) before telling Redis "done", Redis marks the job stalled and runs it a second time (`T3.6`). Plain `INSERT` would create duplicate blocks; wrapping `DELETE WHERE document_id = $1` + `INSERT` inside one SQL `BEGIN ... COMMIT` guarantees zero duplicate blocks no matter how many times the job runs.
- **Cost:** Re-parsing a document rewrites its `document_blocks` rows from scratch.
- **Change my mind:** Never — Rule #5 requires every job to be safe to run twice.

## 3. DB Write Succeeds, Then Redis Enqueue Fails: Outbox Table vs `UPLOADED` Sweeper
- **Options:**
  1. **Sweeper on `rfq_documents`** (periodic check for rows stuck in `status = 'UPLOADED'` older than e.g. 5 seconds, re-enqueuing with the same deterministic `jobId`)
  2. **Dedicated transactional `outbox_events` table** written in the same DB transaction as `rfq_documents`, polled by a relay process
- **Choice:** Option 1 — `UPLOADED` sweeper using deterministic `jobId` (`parse-<docId>-v<ver>`).
- **Why:** For our single-service document intake (`T3.7`), `rfq_documents.status = 'UPLOADED'` *already* acts as a durable state in PostgreSQL! If Redis is stopped during upload, the file and `UPLOADED` row are safely saved; once Redis comes back, the sweeper finds any `UPLOADED` row and calls `queue.add(..., { jobId })` (BullMQ deduplicates automatically if it was already queued). An outbox table is cleaner when 10 different event types must publish to Kafka/RabbitMQ, but adds extra schema/relay boilerplate we don't need yet.
- **Cost:** A brief delay (up to the sweeper interval, e.g. 5–10s) before a Redis-outage upload gets picked up after Redis recovers.
- **Change my mind:** If we later need to publish 5+ unrelated domain events atomically across multiple queues.

## 4. Retryable vs Permanent (Unrecoverable) Errors
- **Options:**
  1. **Classify errors explicitly:** throw `UnrecoverableError` for permanent failures; throw normal `Error` for transient failures (with exponential backoff)
  2. Retry every failed job blindly 3–5 times
- **Choice:** Option 1 — explicit `UnrecoverableError` vs exponential-backoff retries.
- **Why:** Network timeouts, temporary Redis hiccups, or Gemini 429 rate limits succeed on retry after exponential backoff (`2s -> 4s -> 8s`). By contrast, a **password-protected PDF** (`T3.5`), corrupted `.xlsx`, unsupported `.xls`, or spoofed `.txt`-as-`.pdf` (`T3.4`) will fail 100% of the time—retrying them wastes worker slots and API quota.
- **Cost:** Every parser must catch and classify known permanent errors into `UnrecoverableError`.
- **Change my mind:** Never — retrying permanent user-file errors is pure waste.

## 5. One Big Job vs Chain of Small Jobs (With Paid/Rate-Limited LLM Later)
- **Options:**
  1. **Chain of small, checkpointed jobs** (`parse-document` in Phase 3 → `extract-specs` in Phase 4 → `match-catalog` in Phase 4)
  2. One giant monolithic job doing file parsing + OCR + LLM extraction + DB matching
- **Choice:** Option 1 — chain of small jobs, each saving its output to PostgreSQL.
- **Why:** Once a paid or rate-limited LLM call is in the chain, if the final matching step fails, a monolithic job would re-run PDF parsing, OCR, and the LLM call all over again (wasting money and Gemini free-tier quota!). Small jobs checkpoint `document_blocks` in Postgres first, so retries only re-run the step that actually failed.
- **Cost:** Slightly more queue wiring between steps.
- **Change my mind:** Never — checkpointed steps are essential once LLMs enter the pipeline.

## 6. What Goes in the BullMQ Job Payload: File, Text, or Only IDs?
- **Options:**
  1. **Only IDs** (`{ documentId, rfqId, requestId, version }`)
  2. Base64-encoded file bytes or full extracted text inside Redis
- **Choice:** Option 1 — **only IDs** (plus `requestId` for log tracing).
- **Why:** Redis lives in RAM (and we set `noeviction`!). Putting a 10 MB PDF or 50,000 characters of text inside Redis job payloads bloats RAM rapidly and slows down Redis for every other job. Instead, the file lives in `StorageAdapter` (disk/S3) and blocks live in PostgreSQL; Redis only holds tiny ~150-byte ID pointers.
- **Cost:** Worker must read the `rfq_documents` row from Postgres and the file from `StorageAdapter`.
- **Change my mind:** Never — storing large binaries in Redis violates BullMQ best practices.

## 7. Preserving Page, Sheet, and Cell Position (`location`)
- **Options:**
  1. Store a structured `location` JSON object on every `document_blocks` row: `{ page }` for PDF, `{ sheet, cell, row, col }` for Excel, `{ section, messageId }` for `.eml`
  2. Flatten the whole file into one giant plain-text string
- **Choice:** Option 1 — structured `{ blockId, kind, text, location }` per block.
- **Why:** Non-Negotiable Rule #1 requires every extracted spec to carry its exact `sourceText` and let a human verify where it came from. Saving `{ page: 3 }` or `{ sheet: "BOQ", cell: "C14" }` lets the Phase 6 UI jump/highlight the exact cell or page where `"500 anchor bolt"` appeared.
- **Cost:** Slightly larger `document_blocks` table and per-parser location formatting.
- **Change my mind:** Never — without location metadata, engineers cannot audit extracted numbers on 40-page BOQs.

## 8. File Upload Security: Magic Bytes Only vs 3-Layer Defense-in-Depth
- **Options:**
  1. **3-Layer Defense-in-Depth:** (1) Magic-byte check (`file-type`) at upload, (2) strict structural parsing (`pdf-parse` / `exceljs`) in the isolated worker throwing `UnrecoverableError` on malformed files, and (3) never executing uploads—only extracting plain text wrapped as untrusted data.
  2. Rely solely on file extensions (`.pdf`) or magic bytes alone without structural parser failure handling.
- **Choice:** Option 1 — 3-Layer Defense-in-Depth.
- **Why:** An attacker can spoof the first few bytes (e.g., prepending `%PDF-1.4` to a `.txt` file) to bypass magic-byte checks. Magic bytes still stop accidental/lazy spoofs (`T3.4`) in <1ms at the API door, while strict structural parsing in the worker catches spoofed headers without crashing the API, and text-only extraction prevents code execution.
- **Cost:** Both the API upload handler and worker parsers must explicitly validate and handle malformed inputs.
- **Change my mind:** Never — single-layer file checks are trivially bypassed.
