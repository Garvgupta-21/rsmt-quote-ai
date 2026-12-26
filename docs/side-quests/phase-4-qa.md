---
tags: [rsmt-project, phase-4, side-quests]
status: active
---

# Phase 4 Side-Quest Q&A

### Q: What does `queue.ts` (`EXTRACT_SPECS_QUEUE`, `ExtractSpecsJobData`, `buildExtractJobId`) do between `apps/api` and `apps/worker`?
- **Answer:** It defines the shared Station 2 ticket rail (`"extract-specs"`), the IDs-only payload (`{ rfqId, documentId, requestId, version }`), and the hyphenated `jobId` builder (`extract-<documentId>-v<version>`, avoiding `:` which BullMQ reserves) so `api` and `worker` stay in sync and never enqueue duplicates.
- **Analogy:** A two-station kitchen where the order-taker (`api`) and the chef (`worker`) use the exact same ticket rail name and ticket format so orders never get lost or cooked twice.
- **Links:** [[phase-4]], [[BullMQ Idempotency]]

### Q: Why do we keep `LLM_PROVIDER=fake` by default instead of calling Gemini for everything?
- **Answer:** The `fake` provider lets us develop and test offline for ₹0 without hitting Gemini free-tier rate limits, and lets us deliberately inject a lying quote (`T4.6`) to prove our `packages/core` evidence check catches it. Switching to real Gemini later is a 1-line `.env` change (`LLM_PROVIDER=gemini`).
- **Analogy:** Using a flight simulator with pre-recorded weather before burning real jet fuel, plus testing emergency alarms on purpose.
- **Links:** [[phase-4]], [[LLM Adapter]]

### Q: Why does `extractedSpecFieldSchema` put `evidence_quote` and `reason` before `raw_value`?
- **Answer:** LLMs generate text left-to-right; forcing `evidence_quote` → `block_id` → `reason` first grounds the model on actual customer text before it outputs `raw_value`, reducing hallucinations. Leaving `price` and `approved` out of the Zod schema also blocks prompt injection.
- **Analogy:** Making a student highlight the exact sentence in the textbook and explain why *before* writing down their final answer.
- **Links:** [[phase-4]], [[Evidence-First Schema]], [[Prompt Injection Guardrails]]


### Q: How do `extraction.ts`, `queue.ts`, and `evidence.ts` work together in the spec-extraction flow?
- **Answer:** `queue.ts` only defines the BullMQ job ticket (`rfqId`, `documentId`), while `extraction.ts` defines the AI's JSON output shape (`evidence_quote`, `block_id`, `reason`, `raw_value`, `status`). When the AI returns JSON from `document_blocks`, `evidence.ts` checks that `evidence_quote` literally exists in that `block_id`—if not, it drops `raw_value`, marks the spec `missing`, and flags `needsReview = true`.
- **Analogy:** A courier slip (`queue.ts`) delivers the folder, an exam sheet (`extraction.ts`) forces a specific answer format, and a strict grader (`evidence.ts`) crosses out any answer whose textbook quote doesn't match.
- **Links:** [[phase-4]], [[Evidence-First Schema]], [[Spec Provenance]]

### Q: What does `reconcileRowCount` warn about on a 140-row Excel sheet?
- **Answer:** It compares `expectedDataRows` (data rows in the Excel sheet, excluding the header row) against `extractedLinesCount` (lines returned by the AI across all 25-row chunks). If they don't match (e.g., 140 rows in vs 138 lines out), it emits a visible `"Row-count mismatch"` warning so an Engineer checks before quoting.
- **Analogy:** Counting 140 boxes onto a delivery truck and counting 138 off at the warehouse—the clipboard immediately flags 2 missing boxes instead of letting them vanish silently.
- **Links:** [[phase-4]], [[phase-4|Phase 4 Decisions]]

### Q: Why abort extraction on `MAX_LLM_COST_PAISE_PER_RFQ` (`cost_capped`) or after 1 validation retry if we need the file processed?
- **Answer:** Both act as emergency circuit breakers for abnormal cases—a 500-page wrong upload, a runaway retry loop draining free-tier quota, or garbled text failing Zod twice in a row. Normal RFQs cost 1–15 paise and never hit the ₹5 cap, while failed ones stop cleanly for human/Admin inspection instead of burning quota.
- **Analogy:** A fuse box in your house—you want the power on, unless a short circuit draws 10x normal current and risks starting a fire.
- **Links:** [[phase-4]], [[phase-4|Phase 4 Decisions]]
