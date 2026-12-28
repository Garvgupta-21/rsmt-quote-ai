---
tags: [rsmt-project, phase-3, report, queues, parsers]
status: active
---

# Phase 3 Report — File Intake, BullMQ Workers & Document Parsers

> [!NOTE]
> For architecture trade-offs, see [[phase-3|Phase 3 Decisions]]. For all files/functions, see [[codebase-map]].

---

## 1. In Plain Words
Phase 3 lets a `SALES` or `ENGINEER` user upload a messy PDF, Excel (`.xlsx`), or Email (`.eml`) file, validates its real content bytes (not just filename), saves it safely behind a `StorageAdapter`, returns `202 Accepted` immediately, and has a background BullMQ worker parse it into clean, location-tagged text blocks (`document_blocks`) inside PostgreSQL—without calling any LLM yet.
- **Who benefits:**
  - **Sales & Engineers** never wait on frozen uploads, can re-upload safely without duplicates, and get exact `{ page }` or `{ sheet, cell }` positions for every extracted line.
  - **Admins** can inspect failed jobs and retry them cleanly.

---

## 2. Pipeline (Upload → Queue/Sweeper → Worker → PostgreSQL)
```text
POST /rfqs (multipart file)
  └─► authenticate + requirePermission("rfq:upload")
  └─► sniffUploadedFile() [file-type magic bytes; blocks spoofed .pdf & .xls]
  └─► sha256 check on (rfqId, sha256) ─► duplicate? ─► 202 { duplicate: true }
  └─► storage.save() + INSERT rfq_documents (status = "UPLOADED") ─► 202 Accepted
  └─► enqueueParseDocument() [1.5s timeout; if Redis down, 5s sweeper catches it!]
        │
        ▼ (BullMQ "parse-document", jobId = parse-<docId>-v1)
apps/worker/src/index.ts :: processParseJob()
  └─► withRequestContext({ requestId, jobId })
  └─► status = "PARSING" -> storage.read() -> parseDocumentBuffer()
        ├─► PermanentParseError (encrypted PDF / .xls) ─► UnrecoverableError (FAILED, 0 retries)
        └─► Success ─► DB Transaction:
                         DELETE old blocks + INSERT document_blocks
                         + spawn child rfq_documents for .eml attachments
                         + status = "PARSED"
```

---

## 3. File by File (Summary — Full Details in [[codebase-map]])
- **`packages/shared/src/storage.ts` & `queue.ts`:** `LocalDiskStorageAdapter` (path-traversal safe) + `buildParseJobId()` (hyphenated, zero colons).
- **`packages/db/src/schema.ts`:** `rfqs`, `rfq_documents` (unique `(rfqId, sha256)` + `status` index), `document_blocks`.
- **`apps/api/src/services/fileSniff.ts` & `queue.ts`:** Magic-byte validation + 1.5s bounded enqueue + 5s `UPLOADED` sweeper.
- **`apps/api/src/routes/rfqs.ts` & `admin.ts`:** `POST /rfqs`, `GET /rfqs/:id`, `GET /rfqs/:id/documents/:docId/blocks`, `GET /admin/jobs/failed`, `POST /admin/jobs/:id/retry`.
- **`apps/worker/src/parsers/*` & `src/index.ts`:** Unified PDF (`pdfjs-dist`), `.xlsx` (`exceljs`), and `.eml` (`mailparser`) parsers + transactional idempotent worker.
- **`samples/`:** 6 synthetic test files (`01-normal-rfq.pdf` through `06-password-protected.pdf`).

---

## 4. One Real Trace (`samples/03-rfq-with-attachment.eml`)
1. `POST /rfqs` sniffs `03-rfq-with-attachment.eml` → `message/rfc822`, saves file, inserts parent `rfq_documents` (`UPLOADED`), returns `202` with `rfqId`.
2. Worker parses `.eml`: extracts `email_body` (`"Pls quote 500 anchor bolt..."`), `email_quoted` (`"> Earlier we discussed..."`), and `attached-boq.pdf`.
3. Inside one DB transaction, worker saves the 2 email blocks, inserts child `rfq_documents` (`parentDocumentId = parent.id`), marks parent `PARSED`, and enqueues `attached-boq.pdf`.
4. Worker parses `attached-boq.pdf` → saves `pdf-p1` block (`{ page: 1 }`) → marks child `PARSED`.

---

## 5. Failure Table

| What can go wrong | What the system does | Where you see it |
| :--- | :--- | :--- |
| `.txt` renamed to `.pdf` (`T3.4`) or legacy `.xls` | `sniffUploadedFile()` rejects before saving (`400`). | HTTP `400` JSON response. |
| Password-protected PDF (`T3.5`) | `parsePdfBuffer` throws `PermanentParseError` → `UnrecoverableError` (`FAILED`, 0 retries). | `GET /rfqs/:id` + `GET /admin/jobs/failed`. |
| Worker killed mid-job (`T3.6`) | BullMQ re-queues stalled job; `DELETE + INSERT` transaction prevents duplicate blocks. | Worker `stalled` log + `blockCount` stays exact. |
| Redis down during upload (`T3.7`) | File + `UPLOADED` row saved (`202`); 5s sweeper enqueues once Redis returns. | API warning log + `GET /rfqs/:id` moves to `PARSED`. |
| Same file uploaded twice to same RFQ (`T3.8`) | `(rfqId, sha256)` check returns `duplicate: true` without re-queuing. | HTTP `202` `{ duplicate: true }`. |

---

## 6. My Test Sheet (Ready for You to Test)

First, run migration, add `STORAGE_DIR=./uploads` & `MAX_UPLOAD_MB=15` to `.env`, and start **both** API and Worker in separate terminals:
```bash
pnpm db:migrate
# Terminal 1:
pnpm dev:api
# Terminal 2:
pnpm dev:worker
```
Log in as `SALES` in Terminal 3:
```bash
curl -s -c /tmp/sales.cookies -X POST http://localhost:3001/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"sales@rsmt.example","password":"ChangeMeSales123!"}'
```

- **T3.1 (Normal PDF → 202 → PARSED):**
  ```bash
  curl -i -b /tmp/sales.cookies -F "file=@samples/01-normal-rfq.pdf" http://localhost:3001/rfqs
  # Copy rfqId from response, then poll:
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID> | python3 -m json.tool
  ```
  - **Expected:** `202 Accepted` in <1s; polling shows `status: "PARSED"`, `blockCount: 1`.

- **T3.2 (Messy Excel → sheet & cell locations preserved):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/02-messy-boq.xlsx" http://localhost:3001/rfqs | python3 -m json.tool
  # Poll GET /rfqs/<RFQ_ID> for <DOC_ID>, then inspect blocks:
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID>/documents/<DOC_ID>/blocks | python3 -m json.tool
  ```
  - **Expected:** Every row appears with `location.sheet` (`"Tunnel_BOQ"` / `"Delivery_Notes"`), `location.row`, and `location.cell` (`"A4"`, `"A5"`, etc.).

- **T3.3 (`.eml` with attachment → 2 linked documents):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/03-rfq-with-attachment.eml" http://localhost:3001/rfqs | python3 -m json.tool
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID> | python3 -m json.tool
  ```
  - **Expected:** 2 documents (`03-rfq-with-attachment.eml` and `attached-boq.pdf` with `parentDocumentId` pointing to the `.eml`), both `PARSED`.

- **T3.4 (Renamed `.txt` as `.pdf` → rejected):**
  ```bash
  curl -i -b /tmp/sales.cookies -F "file=@samples/04-fake-renamed.pdf" http://localhost:3001/rfqs
  ```
  - **Expected:** `400 Bad Request` (`"File content does not match a valid PDF, Excel (.xlsx), or Email (.eml) file."`).

- **T3.5 (Password-protected PDF → `FAILED` once, no retries):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/06-password-protected.pdf" http://localhost:3001/rfqs | python3 -m json.tool
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID> | python3 -m json.tool
  ```
  - **Expected:** Document reaches `status: "FAILED"` with `"PDF is password-protected or encrypted"`, and worker logs show only **1** attempt (no retries). *(Also test `samples/05-scanned-empty.pdf` to see a `needs_ocr` block!)*

- **T3.6 (Kill worker mid-job → restart → no duplicate blocks):**
  Upload `samples/02-messy-boq.xlsx`, immediately `Ctrl+C` Terminal 2 (`pnpm dev:worker`), restart `pnpm dev:worker`, then check `blockCount` on `GET /rfqs/<RFQ_ID>`.
  - **Expected:** `blockCount` is exact (zero duplicates).

- **T3.7 (Stop Redis, upload, restart Redis):**
  ```bash
  docker compose stop redis
  curl -i -b /tmp/sales.cookies -F "file=@samples/01-normal-rfq.pdf" http://localhost:3001/rfqs
  docker compose start redis
  # Wait ~5-10 seconds for the sweeper, then poll:
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID> | python3 -m json.tool
  ```
  - **Expected:** Upload returns `202` even while Redis is stopped; after Redis restarts, the sweeper enqueues it and status becomes `PARSED`.

- **T3.8 (Upload same file twice to same RFQ → processed once):**
  ```bash
  curl -i -b /tmp/sales.cookies -F "rfqId=<RFQ_ID>" -F "file=@samples/01-normal-rfq.pdf" http://localhost:3001/rfqs
  ```
  - **Expected:** Second upload returns `"duplicate": true` and `GET /rfqs/<RFQ_ID>` still shows only 1 document.

---

## 7. Five Interview Questions (With Strong Answers)

1. **Why return `202 Accepted` and parse in BullMQ instead of inside `POST /rfqs`?**
   *Answer:* A 40-page scanned PDF can take 30–120 seconds to parse/OCR, which times out HTTP proxies and blocks Express. Returning `202` after saving to disk + PostgreSQL keeps uploads sub-second and lets BullMQ handle retries.
2. **Why does BullMQ forbid `:` in custom `jobId`s?**
   *Answer:* BullMQ uses `:` internally to namespace Redis keys; passing `:` throws `Custom Id cannot contain :`. We use hyphens (`parse-<docId>-v1`).
3. **How do you guarantee zero duplicate blocks if a worker crashes after writing to PostgreSQL?**
   *Answer:* By wrapping `DELETE FROM document_blocks WHERE document_id = $1` and `INSERT INTO document_blocks ...` inside a single PostgreSQL transaction (idempotent replace).
4. **What happens if PostgreSQL saves the `UPLOADED` row, and then Redis is down when enqueueing?**
   *Answer:* The upload still returns `202` (`T3.7`), and a 5-second sweeper queries `rfq_documents WHERE status = 'UPLOADED'` and enqueues them with the same deterministic `jobId` once Redis recovers.
5. **Why validate files with magic bytes (`file-type`) instead of `req.file.originalname`?**
   *Answer:* Filenames are user-controlled strings—anyone can rename `malware.txt` to `boq.pdf`. Inspecting the binary header bytes (`%PDF` / OOXML ZIP) stops spoofed files before they hit parsers.

---

## 8. Honest Limits
- Scanned PDFs (`samples/05-scanned-empty.pdf`) are flagged `NEEDS_OCR`, and actual OCR/vision extraction will be wired in Phase 4 when the Gemini LLM adapter is added.
- Hybrid PDF pages (a page with >25 characters of typed intro text *plus* an embedded screenshot/image of a BOQ table) won't trigger the `< 25` char `NEEDS_OCR` heuristic yet (would require inspecting `pdfjs-dist` image operators).
- Polling `GET /rfqs/:id` is used instead of WebSockets/SSE (sufficient for Phase 3).

---

## 9. Suggested Git Commit & PR
- **Branch:** `feat/phase-3-intake-workers`
- **Commit (Slice E):** `docs(phase-3): add synthetic samples, update glossary/codebase-map, and add Phase 3 report`
- **PR:** Merge `feat/phase-3-intake-workers` → `main` (`Closes #<your-phase-3-issue-numbers>`) after `T3.1`–`T3.8` pass.

---

## 10. Obsidian Interview Card
- **Elevator Pitch:** In Phase 3, we built an async document intake pipeline: magic-byte validation, SHA-256 deduplication, `LocalDiskStorageAdapter`, `202 Accepted` uploads with a Redis-outage sweeper, and idempotent BullMQ workers parsing PDF, `.xlsx`, and `.eml` files into location-tagged `document_blocks`.
- **Trade-off 1 (`UPLOADED` sweeper vs dedicated outbox table):** Chose a 5s sweeper on `rfq_documents.status = 'UPLOADED'` with deterministic `jobId`s to avoid extra outbox table boilerplate for a single queue.
- **Trade-off 2 (IDs-only job payload vs file bytes in Redis):** Kept Redis payloads to ~150-byte ID pointers (`{ documentId, rfqId, requestId, version }`) so `noeviction` Redis RAM never bloats with 15MB PDFs.
- **Bug / Failure Mode Debugged:** *(To fill in after running T3.1–T3.8 — e.g., verifying `T3.5` encrypted PDF stops at 1 attempt via `UnrecoverableError` and `T3.7` recovers after Redis restarts.)*
