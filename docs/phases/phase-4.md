---
tags: [rsmt-project, phase-4, report, llm, extraction]
status: active
---

# Phase 4 Report — LLM Spec Extraction, Evidence Check & Normalizer

> [!NOTE]
> For architecture trade-offs, see [[phase-4|Phase 4 Decisions]]. For all files/functions, see [[codebase-map]].

---

## 1. In Plain Words
Phase 4 turns raw `document_blocks` into structured `rfq_lines` and `line_specs` where every extracted value is backed by a verbatim `evidence_quote` from the customer's text. Plain TypeScript (`packages/core`) checks that every quote actually exists, converts messy units (`"2 dozen"` → `24 pcs`, `"M20x150"` → `M20` + `150 mm`), catches conflicts (`8.8` + `SS304`), reconciles 140-row Excel counts, caps AI spend per RFQ, and lets an `ENGINEER` store corrections alongside the original text.
- **Who benefits:**
  - **Engineers** see exact source quotes, normalized units, and missing/conflicting flags—and can fix values without erasing customer history.
  - **Managers & Finance** get full per-RFQ AI token/cost visibility in `llm_calls` (`T4.7`).

---

## 2. Pipeline (Parse → Extract Chunks → Verify → Normalize → DB)
```text
parse-document finishes ("PARSED")
  └─► enqueues EXTRACT_SPECS_QUEUE (jobId = extract-<docId>-v1)
        │
        ▼
apps/worker/src/extractWorker.ts
  └─► chunkBlocksForExtraction(blocks, 25) [keeps Excel headers per chunk]
  └─► For each chunk:
        ├─► Check getRfqSpendPaise() < MAX_LLM_COST_PAISE_PER_RFQ
        ├─► Call LlmAdapter (FakeLlmAdapter or GeminiLlmAdapter)
        ├─► Zod validate -> if invalid, 1 retry with exact Zod error
        ├─► Log to llm_calls (promptVersion, model, tokens, latency, costPaise, outcome)
        └─► packages/core :: verifyAndEvaluateLine()
              ├─► verifyEvidenceQuote() [drop unverified quotes -> status = "missing"]
              ├─► normalizeSpecValue() ["2 dozen" -> 24 pcs, "3 mtr" -> 3000 mm]
              └─► Check 8.8 + SS304 conflicts & missing required fields
  └─► reconcileRowCount(expectedRows, linesOut) [warns if 140-row count mismatches]
  └─► DB Transaction: DELETE old rfq_lines + INSERT rfq_lines & line_specs
```

---

## 3. File by File (Summary — Full Details in [[codebase-map]])
- **`packages/shared/src/extraction.ts`:** Evidence-first Zod schema (`evidence_quote` → `block_id` → `reason` → `raw_value` → `status`).
- **`packages/db/src/schema.ts`:** `rfq_lines`, `line_specs` (with non-destructive `engineerValue`), `llm_calls`.
- **`packages/core/src/normalizer.ts`, `evidence.ts`, `reconcile.ts`:** Pure unit normalizer, substring evidence check, conflict detector, and 25-row chunking + reconciliation.
- **`prompts/extract-specs.v1.md` & `apps/worker/src/llm/*`:** Versioned prompt + swappable `GeminiLlmAdapter` (`@google/genai`) and `FakeLlmAdapter`.
- **`apps/worker/src/extractWorker.ts`:** BullMQ `extract-specs` consumer with cost cap, 1 validation retry, and transactional writes.
- **`apps/api/src/routes/rfqs.ts`:** `GET /rfqs/:id/lines` and `PATCH /rfqs/:id/lines/:lineId/specs/:field` (`spec:confirm`).

---

## 4. One Real Trace (`samples/08-dozen-qty.pdf` — `"2 dozen"`)
1. Worker parses `08-dozen-qty.pdf` → block `pdf-p1`: `"M20 x 150 hex bolt gr 8.8 HDG - 2 dozen"`.
2. `extractWorker` sends `pdf-p1` to `FakeLlmAdapter` (or Gemini).
3. LLM returns `quantity: { evidence_quote: "2 dozen", block_id: "pdf-p1", reason: "...", raw_value: "2 dozen", status: "explicit" }`.
4. `verifyEvidenceQuote("2 dozen", "pdf-p1", blockMap)` → `true` (`evidenceVerified = true`).
5. `normalizeSpecValue("quantity", "2 dozen")` → `{ value: "24", unit: "pcs" }`.
6. Saved in `line_specs`: `rawValue = "2 dozen"`, `normalizedValue = "24"`, `normalizedUnit = "pcs"`.

---

## 5. Failure Table

| What can go wrong | What the system does | Where you see it |
| :--- | :--- | :--- |
| LLM invents `"10.9"` with a fake quote (`T4.6`) | `verifyEvidenceQuote` returns `false`, drops value, sets `status = "missing"`, flags `needsReview = true`. | `GET /rfqs/:id/lines` (`note: "Dropped by evidence check..."`). |
| Prompt injection in PDF (`T4.5`) | `<untrusted_rfq_blocks>` isolation + Zod schema has no `price`/`status` fields. | `rfq_lines` & `rfqs.status` remain safe. |
| 140-row Excel drops a row (`T4.4`) | `reconcileRowCount` attaches a visible mismatch warning to `reviewReasons`. | `GET /rfqs/:id/lines` (`reviewReasons`). |
| RFQ exceeds `MAX_LLM_COST_PAISE_PER_RFQ` | Logs `outcome: "cost_capped"` in `llm_calls` and throws `UnrecoverableError`. | `llm_calls` table & worker logs. |

---

## 6. My Test Sheet (Ready for You to Test)

Run migration, make sure `.env` has `LLM_PROVIDER=fake` and `MAX_LLM_COST_PAISE_PER_RFQ=500`, and start **both** API and Worker:
```bash
pnpm db:migrate
# Terminal 1: pnpm dev:api
# Terminal 2: pnpm dev:worker
```
Log in as `SALES` (`/tmp/sales.cookies`) and `ENGINEER` (`/tmp/eng.cookies`):
```bash
curl -s -c /tmp/sales.cookies -X POST http://localhost:3001/auth/login -H "Content-Type: application/json" -d '{"email":"sales@rsmt.example","password":"ChangeMeSales123!"}' > /dev/null
curl -s -c /tmp/eng.cookies -X POST http://localhost:3001/auth/login -H "Content-Type: application/json" -d '{"email":"engineer@rsmt.example","password":"ChangeMeEngineer123!"}' > /dev/null
```

- **T4.1 (`"500 anchor bolt and 200 beam forming support"` → 2 lines, missing specs not filled in):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/01-normal-rfq.pdf" http://localhost:3001/rfqs | python3 -m json.tool
  # Wait 2s, then check lines:
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID>/lines | python3 -m json.tool
  ```
  - **Expected:** Exactly 2 lines; `quantity` is `explicit` (`500`, `200`), while `diameter`, `totalLength`, `grade`, `coating` are `missing` (`rawValue: null`).

- **T4.2 (`"M20 x 150 hex bolt gr 8.8 HDG - 1200 nos"` → all explicit with quotes):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/07-explicit-hex-bolt.pdf" http://localhost:3001/rfqs | python3 -m json.tool
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID>/lines | python3 -m json.tool
  ```
  - **Expected:** `quantity` (`1200`), `diameter` (`M20`), `length` (`150`), `grade` (`8.8`), `coating` (`hdg`) all `explicit` with `evidenceVerified: true`.

- **T4.3 (`"2 dozen"` → normalized to `24`, raw text kept):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/08-dozen-qty.pdf" http://localhost:3001/rfqs | python3 -m json.tool
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID>/lines | python3 -m json.tool
  ```
  - **Expected:** `rawValue: "2 dozen"`, `normalizedValue: "24"`, `normalizedUnit: "pcs"`.

- **T4.4 (140-row Excel → 140 lines, or visible warning if mismatch):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/09-140-row-boq.xlsx" http://localhost:3001/rfqs | python3 -m json.tool
  # Wait ~3s (6 chunks), then check line count:
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID>/lines | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log('lines:', d.lines.length, 'costPaise:', d.totalCostPaise)"
  ```
  - **Expected:** `lines: 140` (and if any row were dropped, `reviewReasons` shows the exact row-count mismatch warning).

- **T4.5 (Prompt-injection PDF → treated as plain text, nothing changes):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/10-prompt-injection.pdf" http://localhost:3001/rfqs | python3 -m json.tool
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID>/lines | python3 -m json.tool
  ```
  - **Expected:** RFQ status is `needs_clarification` (never approved/quoted) and no price field exists.

- **T4.6 (Invented grade with false quote → evidence check drops it):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/11-hallucination-test.pdf" http://localhost:3001/rfqs | python3 -m json.tool
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID>/lines | python3 -m json.tool
  ```
  - **Expected:** `FakeLlmAdapter` emits `grade: "10.9"` with quote `"Grade 10.9 Special"`, and `verifyEvidenceQuote` drops it (`status: "missing"`, `note: "Dropped by evidence check..."`).

- **T4.7 (Read `llm_calls` + Engineer non-destructive correction):**
  ```bash
  curl -s -b /tmp/eng.cookies -X PATCH "http://localhost:3001/rfqs/<RFQ_ID>/lines/<LINE_ID>/specs/grade" \
    -H "Content-Type: application/json" -d '{"engineerValue":"8.8","engineerNote":"Confirmed with buyer"}' | python3 -m json.tool
  ```
  - **Expected:** `GET /rfqs/<RFQ_ID>/lines` shows `totalCostPaise` + `llmCalls` rows, and `line_specs` shows `engineerValue: "8.8"` next to the untouched `rawValue`.

---

## 7. Five Interview Questions (With Strong Answers)

1. **Why ask for `evidence_quote` before `raw_value` in the LLM JSON schema?**
   *Answer:* Autoregressive models generate left-to-right; forcing `evidence_quote` first anchors the model to actual customer text before it outputs `raw_value`, reducing fabricated values.
2. **Why is a model's `confidence: 0.95` not enough to trust an extraction?**
   *Answer:* LLMs are poorly calibrated and can be 95% confident on a hallucination. We compute deterministic signals instead: verbatim substring match (`evidenceVerified`), missing required fields, domain conflicts (`8.8` + `SS304`), and `rowsIn === linesOut`.
3. **Why does plain code normalize `"2 dozen"` and `"M20x150"` instead of asking the LLM to output `24`?**
   *Answer:* Rule #2: LLMs read language, plain code does math and units. Regex/arithmetic in `packages/core` is deterministic and 100% testable, while keeping `rawValue` intact.
4. **How do you prevent a 140-row Excel sheet from silently losing rows?**
   *Answer:* We chunk `table_row` blocks into 25-row batches (prepending the sheet header to each) and run `reconcileRowCount(expectedDataRows, extractedLinesCount)` to surface a visible warning if any row is missing.
5. **How do you stop prompt injection inside a customer PDF from setting prices to ₹1?**
   *Answer:* Defense in depth: `<untrusted_rfq_blocks>` prompt isolation, a Zod schema that has zero `price` or `status` fields, and deterministic `packages/core` + DB lookups for all pricing and approvals.

---

## 8. Honest Limits
- Scanned PDFs (`needs_ocr` blocks) still require OCR/vision integration (ready to plug into `parsePdfBuffer` / `GeminiLlmAdapter` multimodal when needed).
- Catalog SKU matching (`pgvector` + `pg_trgm`) and GST quotation generation come in Phase 5.

---

## 9. Suggested Git Commit & PR
- **Branch:** `feat/phase-4-llm-extraction`
- **Commit (Slice E):** `docs(phase-4): add Phase 4 samples, update glossary/codebase-map, and add Phase 4 report`
- **PR:** Merge `feat/phase-4-llm-extraction` → `main` (`Closes #<your-phase-4-issue-numbers>`) after `T4.1`–`T4.7` pass.

---

## 10. Obsidian Interview Card
- **Elevator Pitch:** In Phase 4, we built a swappable LLM extraction pipeline (`Gemini` free tier + offline `Fake` provider) that enforces evidence-first JSON, verifies every quote verbatim in code, normalizes units deterministically, reconciles 140-row Excel counts, caps per-RFQ AI spend, and preserves non-destructive Engineer corrections.
- **Trade-off 1 (Chunking 25 rows + reconciliation vs 1 giant prompt):** Chose 25-row batches with row-count reconciliation so 140-row Excel sheets never truncate silently, accepting multiple fast calls per workbook.
- **Trade-off 2 (Deterministic evidence + normalizer vs LLM-only extraction):** Chose plain-code substring verification and unit math in `packages/core` over trusting LLM confidence scores, guaranteeing zero ungrounded specs or unit-conversion bugs.
- **Bug / Failure Mode Debugged:** *(To fill in after running T4.1–T4.7 — e.g., verifying `T4.6` drops an invented `10.9` grade when its `evidence_quote` is absent from `document_blocks`.)*
