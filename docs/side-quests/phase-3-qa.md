---
tags: [rsmt-project, phase-3, side-quests]
status: active
---

# Phase 3 Side-Quest Q&A

### Q: Does SHA-256 hash the filename or the file's contents, and does it scramble the file before Gemini reads it?
- **Answer:** SHA-256 reads the **entire file's bytes** in memory and produces a 64-character text string stored in `rfq_documents.sha256`—it never modifies or encrypts the original file. Two different files with the same name (`rfq.pdf`) get different hashes, while the exact same file uploaded twice gets caught as a duplicate even if renamed.
- **Analogy:** A DNA test on the actual person (file bytes), not reading their name tag (filename)—and taking a DNA swab doesn't change the person.
- **Links:** [[phase-3]], [[BullMQ Idempotency]]

### Q: Which errors stop immediately (`UnrecoverableError`) vs retry, and how does the Sweeper work?
- **Answer:** Temporary glitches (timeouts, rate limits, worker crashes) retry with exponential backoff (`2s → 4s → 8s`), while permanent file errors (password-protected PDF, spoofed `.txt`-as-`.pdf`, unsupported `.xls`) throw `UnrecoverableError` and fail once with 0 retries. The **sweeper** is a simple `setInterval` timer (not a BullMQ job) that checks PostgreSQL for `UPLOADED` rows stuck when Redis was down and re-queues them once Redis returns.
- **Analogy:** You wait and re-dial a busy phone line (retry), but hang up immediately on a disconnected number (`UnrecoverableError`)—while a desk clerk (`sweeper`) checks an inbox tray every 10 seconds for orders written down while the phone line was dead.
- **Links:** [[phase-3]], [[BullMQ Idempotency]]

### Q: How does `StorageAdapter` work, and why does it help with free deployment later?
- **Answer:** `StorageAdapter` is a single interface (`save`, `read`, `exists`) that `apps/api` and `apps/worker` call instead of touching `fs` directly. Today it uses `LocalDiskStorageAdapter` (`./uploads/`), and later for free cloud hosting (where local disk wipes on restart) we only swap in an S3-compatible adapter (like Cloudflare R2's 10 GB free tier) in one file.
- **Analogy:** A universal power-plug adapter: your laptop (API/worker) plugs into the same socket regardless of whether the wall is local disk or cloud storage.
- **Links:** [[phase-3]]

### Q: What is `document_blocks`, who creates it, and why do we store it before calling Gemini?
- **Answer:** Plain TypeScript parsers (`pdf-parse`, `exceljs`, `mailparser`) inside `apps/worker` create `document_blocks` rows—no LLM is involved yet. Each row holds `{ documentId, blockIndex, blockId, kind, text, location }`, so Gemini reads clean text instead of raw binaries and rate-limit retries never re-parse a 40-page PDF.
- **Analogy:** Pre-chopping vegetables into labeled bowls (`document_blocks`) before the head chef (Gemini) starts cooking.
- **Links:** [[phase-3]], [[LLM Adapter]]

### Q: How do we capture `location` (`{ page }` / `{ sheet, row, cell }`), and why isn't `Ctrl+F` search enough?
- **Answer:** As `exceljs` loops over rows and `pdf-parse` reads pages, the parser attaches `{ sheet, row, cell }` or `{ page }` directly to each `document_blocks` row. Unlike `Ctrl+F` (which finds 15 occurrences of `"M20"` in a 40-page tender), `location` links each extracted spec and `MISSING` warning badge directly back to its exact source page or cell.
- **Analogy:** A sticky bookmark pointing to `"Sheet Tunnel_BOQ, Cell C14"` rather than shouting `"the word M20 is somewhere in this binder."`
- **Links:** [[phase-3]]

### Q: Why does `LocalDiskStorageAdapter` need `resolveSafePath()`?
- **Answer:** A malicious filename containing `../../.env` could otherwise escape the `./uploads/` folder and read or overwrite sensitive files. `resolveSafePath()` resolves the full path and throws an error if it does not stay inside `baseDir`.
- **Analogy:** A security guard checking that your locker key only opens lockers inside the gym, not the manager's safe down the hall.
- **Links:** [[phase-3]], [[StorageAdapter]]

### Q: Why does `fileSniff.ts` run in `apps/api/src/services/` instead of `apps/worker` or `middleware/`?
- **Answer:** `POST /rfqs` validates magic bytes at the front door before saving anything to disk or DB, so `apps/worker` only sees already-verified `mimeType`s. It lives in `services/` (not `middleware/`) because it is pure file-inspection logic specific to uploads rather than cross-route HTTP plumbing.
- **Analogy:** A bouncer checking IDs at the club entrance (`apps/api`) so the bartenders (`apps/worker`) don't have to check IDs on every drink order.
- **Links:** [[phase-3]]

### Q: Why put a ticket in Redis for `apps/worker` instead of calling `parse()` directly inside `POST /rfqs`?
- **Answer:** Calling `parse()` inside `POST /rfqs` freezes the HTTP request on large PDFs (causing 30s browser timeouts) and loses the work if the server restarts. Redis acts as a durable doorbell holding `{ documentId }` so `POST /rfqs` replies `202` in 0.05s while `apps/worker` parses in the background with automatic retries.
- **Analogy:** A cashier (`apps/api`) writing an order slip onto the kitchen rail (`Redis`) and handing you a buzzer (`202`) instead of making everyone wait in line while the chef (`apps/worker`) cooks a 40-minute dish.
- **Links:** [[phase-3]], [[BullMQ Idempotency]]

### Q: Why does `< 25` characters trigger `NEEDS_OCR`, and what about hybrid PDFs (text + picture)?
- **Answer:** Scanned PDFs often contain a tiny invisible footer like `"Page 1"` (<25 chars) while the actual BOQ is trapped in pixels, so `< 25` chars flags `needs_ocr`. Our Phase 3 heuristic misses hybrid pages (typed intro text >25 chars + embedded table screenshot), which production systems catch by checking `pdfjs-dist` image operators (`paintImageXObject`).
- **Analogy:** A metal detector beeping when a suitcase has zero paper inside—it catches empty-text scans, though a hybrid suitcase with one real book hiding a photo needs an X-ray (`paintImageXObject`).
- **Links:** [[phase-3]]

### Q: What happens step by step if `apps/worker` dies mid-job (in RAM, in SQL, or after `COMMIT`)?
- **Answer:** Redis keeps the job in an `"active"` lock (never deleting it until acked). If the worker dies in RAM or mid-transaction, Postgres rolls back and Redis re-queues the `stalled` job; if it dies right after `COMMIT` before acking Redis, Attempt #2's `DELETE + INSERT` transaction replaces the blocks cleanly with zero duplicates.
- **Analogy:** A chef keeping the order ticket clipped to the rail until the dish is handed out—if the chef faints mid-cook or drops the plate, a backup chef re-makes the exact dish cleanly without serving two plates.
- **Links:** [[phase-3]], [[BullMQ Idempotency]]
