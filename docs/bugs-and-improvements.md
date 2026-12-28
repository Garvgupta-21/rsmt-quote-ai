---
tags: [rsmt-project, bugs, improvements, interview]
status: active
---

# Bugs Found & Improvements Caught (Interview Log)

A living log of real bugs and architectural gaps caught during development and testing—great material for *"Tell me about a tough bug you debugged"* in interviews.

---

## 1. Monorepo `cwd` Mismatch on Relative `STORAGE_DIR=./uploads` (Phase 3)
- **Symptom:** `apps/api` saved uploaded PDFs successfully, but `apps/worker` crashed with `ENOENT: no such file or directory`.
- **Root Cause:** `pnpm dev:api` runs with `process.cwd() = apps/api/`, while `pnpm dev:worker` runs with `process.cwd() = apps/worker/`. A relative `./uploads` path resolved to two different folders.
- **Fix:** Added `findMonorepoRoot()` in `packages/shared/src/env.ts` to resolve relative `STORAGE_DIR` paths against the monorepo root (`rsmt-quote-ai/uploads/`).
- **Interview Takeaway:** Never rely on `process.cwd()` for shared file paths in a monorepo; anchor relative paths to the workspace root or use object storage (S3).

---

## 2. Correlated Raw SQL `blockCount` Returning `0` (Phase 3)
- **Symptom:** `GET /rfqs/:id` showed `"blockCount": 0` even though `GET /rfqs/:id/documents/:docId/blocks` returned 1 block.
- **Root Cause:** An inline correlated raw `sql` subquery inside `.select(...)` was fragile in Drizzle.
- **Fix:** Replaced it with a typed Drizzle `count()` + `groupBy(documentBlocks.documentId)` query (`inArray`) in `apps/api/src/routes/rfqs.ts`.
- **Interview Takeaway:** Prefer explicit `GROUP BY` queries over correlated subqueries in ORMs—easier to debug, type-check, and optimize.

---

## 3. ESM Circular Import Temporal Dead Zone (`PRODUCT_FAMILIES`) (Phase 4)
- **Symptom:** `pnpm db:migrate` crashed at boot with `ReferenceError: Cannot access 'PRODUCT_FAMILIES' before initialization`.
- **Root Cause:** `packages/shared/src/index.ts` imported `./extraction.js` at the top while exporting `PRODUCT_FAMILIES` at the bottom, and `extraction.ts` imported `PRODUCT_FAMILIES` back from `./index.js`.
- **Fix:** Extracted `PRODUCT_FAMILIES` into a zero-import leaf module `packages/shared/src/families.ts`.
- **Interview Takeaway:** Barrel files (`index.ts`) should only re-export; never import from `index.ts` inside sibling modules of the same package.

---

## 4. Hybrid PDF Blind Spot (`> 25` Chars Header + Scanned Image) (Phase 5 Review)
- **Symptom / Risk:** A scanned BOQ PDF with a 30-char text header/footer (e.g., `"Page 1 of 4 - Confidential"`) passes `MIN_TEXT_CHARS_PER_PAGE = 25` and skips `needs_ocr`, silently missing the entire scanned table.
- **Improvement:** Inspect `page.getOperatorList()` in `pdfjs-dist` for image-drawing operators (`OPS.paintImageXObject` / `OPS.paintInlineImageXObject`). If a page has embedded images AND low text density (e.g., `< 200` chars), flag it `needs_ocr`.
- **Interview Takeaway:** Character-count heuristics alone fail on hybrid PDFs; checking PDF page operator lists catches embedded raster tables.

---

## 5. Missing Exact Field Names in `prompts/extract-specs.v1.md` (Phase 5 Review)
- **Symptom / Risk:** Listing only the 10 `product_family` names in `extract-specs.v1.md` without listing the exact spec field names (`quantity`, `anchorShape`, `totalLength`, `grade`, `coating`) means a real LLM could output `"qty"` or `"number"`, causing `ruleEngine.ts` to falsely flag `MISSING_FIELD`.
- **Improvement:** Include the exact allowed field names per family in the extraction prompt AND/OR normalize common key aliases (`qty`/`count`/`number` → `quantity`) deterministically in `packages/core`.
- **Interview Takeaway:** Prompt contracts and deterministic code schemas must agree on exact property names, not just types.
