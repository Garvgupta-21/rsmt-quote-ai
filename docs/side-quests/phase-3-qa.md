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
