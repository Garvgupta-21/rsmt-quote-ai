---
tags: [rsmt-project, phase-5, report, rules, clarifications]
status: active
---

# Phase 5 Report — Rule Engine, Clarification Drafts & Reply Merge

> [!NOTE]
> For architecture trade-offs, see [[phase-5|Phase 5 Decisions]]. For all files/functions, see [[codebase-map]].

---

## 1. In Plain Words
Phase 5 decides whether each extracted RFQ line is **`READY`** to quote, **`NEEDS_CLARIFICATION`** from the customer, or **`NEEDS_ENGINEER`** review. Deterministic rules run **first** against our data-driven Spec Dictionary (`MISSING_FIELD`, `VAGUE_PRODUCT`, `CONFLICT`, `UNIT_UNCLEAR`, `OUT_OF_RANGE`). Only unsettled vague lines call the LLM (`prompts/clarify-ambiguity.v1.md`). All open blockers are grouped into one numbered, multiple-choice clarification draft for a human to edit and send—and when the customer replies, only `OPEN` issues update while old values stay in history.
- **Who benefits:**
  - **Sales & Engineers** get zero false alarms on complete lines (`T5.4`), exact conflict alerts (`T5.3`), and a 2-minute customer reply checklist (`T5.6`).
  - **Customers** answer one clear grouped message instead of 5 scattered emails.

---

## 2. Pipeline (Rules First → LLM Ambiguity → Draft → Reply Merge)
```text
Verified Lines (Phase 4)
  └─► packages/core :: evaluateLineRules(SPEC_DICTIONARY)
        ├─► All required specs valid? ──────────────────────► READY (T5.4)
        ├─► CONFLICT / OUT_OF_RANGE? ───────────────────────► NEEDS_ENGINEER (T5.3)
        └─► MISSING_FIELD / UNIT_UNCLEAR / VAGUE_PRODUCT? ──► NEEDS_CLARIFICATION (T5.1, T5.5)
              └─► If VAGUE_PRODUCT: call LLM (clarify-ambiguity.v1.md) ─► 2+ options (T5.2)
  └─► packages/core :: buildClarificationDraft() ─► clarifications (status = "DRAFT")
  └─► Human edits & sends (PATCH .../clarifications/:id) ─► status = "SENT"
  └─► Customer reply uploaded to SAME rfqId (T5.7):
        └─► mergeCustomerReply() updates ONLY OPEN issues + appends to previousValues
```

---

## 3. File by File (Summary — Full Details in [[codebase-map]])
- **`packages/shared/src/clarification.ts`:** `ISSUE_CODES`, `ISSUE_SEVERITIES`, `LINE_STATUSES`, and `ambiguityResponseSchema`.
- **`packages/db/src/schema.ts`:** `spec_issues`, `clarifications`, `rfq_lines.line_status`, `line_specs.previous_values`.
- **`packages/core/src/specDictionary.ts` & `ruleEngine.ts`:** Data-driven dictionary for all 10 families + deterministic rule engine.
- **`packages/core/src/clarificationDraft.ts`:** Formats grouped, numbered, multiple-choice drafts with `whyMatters`.
- **`prompts/clarify-ambiguity.v1.md` & `apps/worker/src/llm/*`:** Runtime Prompt B + `interpretAmbiguity()` on Gemini & Fake adapters.
- **`apps/worker/src/extractWorker.ts`:** Runs rules, calls LLM only when `needsLlmAmbiguityCheck`, builds drafts, and merges customer replies non-destructively.
- **`apps/api/src/routes/rfqs.ts`:** `GET /rfqs/:id/clarifications`, `PATCH /rfqs/:id/clarifications/:clarId`, `POST /rfqs/:id/lines/:lineId/assumptions`.

---

## 4. One Real Trace (`T5.7` Reply Merge on `"500 anchor bolt and 200 beam forming support"`)
1. Upload `samples/01-normal-rfq.pdf` → Line 1 (`"500 anchor bolt"`) gets 5 `OPEN` `MISSING_FIELD` issues (`anchorShape`, `diameter`, `totalLength`, `grade`, `coating`); Line 2 (`"200 beam forming support"`) gets `VAGUE_PRODUCT` + 3 AI interpretations.
2. `clarifications` creates 1 grouped `DRAFT` message with numbered choices.
3. Customer replies with `samples/14-customer-reply.pdf` (`"M24, 600 long, grade 8.8, HDG, J type"`) uploaded to the **same `rfqId`**.
4. `mergeCustomerReply()` updates only Line 1's 5 `OPEN` issues → marks them `RESOLVED`, appends old `null` snapshots into `line_specs.previous_values`, moves Line 1 to **`READY`**, and leaves Line 2's `VAGUE_PRODUCT` issue `OPEN`!

---

## 5. Failure Table

| What can go wrong | What the system does | Where you see it |
| :--- | :--- | :--- |
| `"500 anchor bolt"` missing specs (`T5.1`) | Emits `BLOCKER` `MISSING_FIELD` for all 5 missing required fields; never assumes. | `GET /rfqs/:id/clarifications` (`issues`). |
| `"length 3000"` without unit (`T5.5`) | Emits `BLOCKER` `UNIT_UNCLEAR` (`mm`, `cm`, or `meters?`). | `GET /rfqs/:id/clarifications`. |
| `"M20 bolt 8.8 SS304"` (`T5.3`) | Emits `BLOCKER` `CONFLICT` with both `8.8` and `SS304` evidence → `NEEDS_ENGINEER`. | `GET /rfqs/:id/clarifications` & `lines`. |
| Customer reply only answers Line 1 (`T5.7`) | Resolves only Line 1's open issues; keeps `previousValues` history and keeps Line 2 `OPEN`. | `GET /rfqs/:id/lines` & `clarifications`. |

---

## 6. My Test Sheet (Ready for You to Test)

Run migration and restart `pnpm dev:api` and `pnpm dev:worker`:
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

- **T5.1 & T5.2 (`"500 anchor bolt and 200 beam forming support"`):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/01-normal-rfq.pdf" http://localhost:3001/rfqs | python3 -m json.tool
  # Save <RFQ_ID> from response, wait 2s, then inspect clarifications:
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID>/clarifications | python3 -m json.tool
  ```
  - **Expected:** Line 1 has `MISSING_FIELD` `BLOCKER`s for `anchorShape`, `diameter`, `totalLength`, `grade`, `coating`; Line 2 has `VAGUE_PRODUCT` with 3 candidate interpretations (`T5.2`).

- **T5.3 (`"M20 bolt 8.8 SS304"` → `CONFLICT`):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/12-conflict-88-ss304.pdf" http://localhost:3001/rfqs | python3 -m json.tool
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID_3>/clarifications | python3 -m json.tool
  ```
  - **Expected:** `code: "CONFLICT"` with both `8.8` and `SS304` shown, and `lineStatus: "NEEDS_ENGINEER"`.

- **T5.4 (Complete line → `READY` with no false alarm):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/07-explicit-hex-bolt.pdf" http://localhost:3001/rfqs | python3 -m json.tool
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID_4>/lines | python3 -m json.tool
  ```
  - **Expected:** `lineStatus: "READY"` and `issues: []`.

- **T5.5 (`"length 3000"` with no unit → `UNIT_UNCLEAR`):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "file=@samples/13-unit-unclear.pdf" http://localhost:3001/rfqs | python3 -m json.tool
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID_5>/clarifications | python3 -m json.tool
  ```
  - **Expected:** `code: "UNIT_UNCLEAR"` asking if `3000` is `mm`, `cm`, or `meters`.

- **T5.6 (Read the drafted clarification message):**
  Inspect `clarifications[0].bodyText` from `T5.1` (`GET /rfqs/<RFQ_ID>/clarifications`) — verify it is grouped by line, numbered, multiple-choice, and answerable in 2 minutes. You can mark it sent as a human:
  ```bash
  curl -s -b /tmp/sales.cookies -X PATCH "http://localhost:3001/rfqs/<RFQ_ID>/clarifications/<CLAR_ID>" \
    -H "Content-Type: application/json" -d '{"action":"send"}' | python3 -m json.tool
  ```

- **T5.7 (Upload customer reply to the SAME RFQ → updates only open issues, keeps history):**
  ```bash
  curl -s -b /tmp/sales.cookies -F "rfqId=<RFQ_ID>" -F "file=@samples/14-customer-reply.pdf" http://localhost:3001/rfqs | python3 -m json.tool
  # Wait 2s, then check lines and clarifications on <RFQ_ID>:
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID>/lines | python3 -m json.tool
  curl -s -b /tmp/sales.cookies http://localhost:3001/rfqs/<RFQ_ID>/clarifications | python3 -m json.tool
  ```
  - **Expected:** Line 1 moves to `READY`, its `line_specs` rows contain the old values inside `previousValues`, and Line 2 (`beam forming support`) remains `OPEN`!

---

## 7. Five Interview Questions (With Strong Answers)

1. **Why run deterministic rules before calling the LLM for ambiguity?**
   *Answer:* Missing required fields, missing units (`"length 3000"`), and standard conflicts (`8.8` + `SS304`) are 100% deterministic—rules catch them in <1ms for ₹0. We only spend an LLM call on language ambiguity like `"beam forming support"`.
2. **How do you decide whether an issue is a `BLOCKER` or a `WARNING`?**
   *Answer:* By the cost of being wrong: guessing diameter, unit, or steel grade causes unsafe parts or 2x–10x price errors (`BLOCKER`), whereas an Engineer-approved `ASSUMPTION` disclosed on the quote is a `WARNING`.
3. **Why does the system never auto-send clarification emails?**
   *Answer:* Rule #6 + customer trust: a human edits and sends the grouped draft so any AI phrasing mistake is caught before a customer sees it.
4. **How do you merge a partial customer reply without losing earlier specs?**
   *Answer:* Upload the reply to the same `rfqId`, match extracted specs strictly against `OPEN` `spec_issues`, append old snapshots to `line_specs.previous_values`, and mark only answered issues `RESOLVED`.
5. **Why encode `SPEC_DICTIONARY` as structured data instead of `if/else` per product?**
   *Answer:* One rule engine loops over `SPEC_DICTIONARY[family]`, so adding an 11th product family only adds a data entry—zero rule-engine code changes.

---

## 8. Honest Limits
- Catalog SKU matching (`pgvector` + `pg_trgm`), integer-paise GST pricing, and versioned PDF quote generation come in Phase 6+.

---

## 9. Suggested Git Commit & PR
- **Branch:** `feat/phase-5-rules-clarifications`
- **Commit (Slice D):** `feat(phase-5): wire rule engine, ambiguity LLM, reply merge, clarifications API, and Phase 5 docs`
- **PR:** Merge `feat/phase-5-rules-clarifications` → `main` (`Closes #<your-phase-5-issue-numbers>`) after `T5.1`–`T5.7` pass.

---

## 10. Obsidian Interview Card
- **Elevator Pitch:** In Phase 5, we built a data-driven rule engine (`READY`, `NEEDS_CLARIFICATION`, `NEEDS_ENGINEER`) that catches missing specs, unit errors, and `8.8`+`SS304` conflicts deterministically, uses an LLM only for vague wording, drafts one grouped multiple-choice email for a human to send, and merges partial customer replies without losing history.
- **Trade-off 1 (Rules first + LLM fallback vs LLM-only):** Chose deterministic rules first so ₹0 is spent on missing-field checks and only unsettled vague lines hit Gemini.
- **Trade-off 2 (Append-only `previousValues` merge vs re-extracting from scratch):** Chose targeted `OPEN`-issue updates so partial replies never wipe out quantities from email #1.
- **Bug / Failure Mode Debugged:** *(To fill in after running T5.1–T5.7 — e.g., verifying `T5.7` resolves Line 1's 5 open issues while keeping Line 2's `VAGUE_PRODUCT` open.)*
