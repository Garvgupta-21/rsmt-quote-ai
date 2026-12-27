---
tags: [rsmt-project, phase-5, rules, clarifications, decisions]
status: active
---

# Phase 5 — THINK FIRST Decisions

## 1. Which Ambiguities Can Rules Find With Certainty vs Language Understanding?
- **Options:**
  1. **Rules first (`packages/core`), LLM second (only for unsettled lines):** Deterministic rules check missing required fields (`MISSING_FIELD`), missing units (`"length 3000"` → `UNIT_UNCLEAR`), numeric bounds (`OUT_OF_RANGE`), and grade/material contradictions (`8.8` + `SS304` → `CONFLICT`). Only if the product family is `unknown` or wording is vague (`"200 beam forming support"`) do we call the LLM (`prompts/clarify-ambiguity.v1.md`) to propose candidate interpretations with evidence.
  2. Send every line to an LLM to decide if it is `READY` or `NEEDS_CLARIFICATION`.
- **Choice:** Option 1 — rules first, LLM only for lines rules cannot settle.
- **Why:** Checking whether `diameter` is null, `length` has no unit (`"length 3000"`), or `8.8` conflicts with `SS304` is 100% deterministic—running rules first costs \$0, takes <1ms, and never misses a required field (`T5.1`, `T5.3`, `T5.5`). The LLM is reserved strictly for language ambiguity like `"beam forming support"` (`T5.2`).
- **Cost:** We must encode our `docs/spec-dictionary.md` rules as structured data in `packages/core`.
- **Change my mind:** Never — deterministic rule checks are faster, cheaper, and auditable.

## 2. BLOCKER vs WARNING (Based on Cost of Being Wrong)
- **Options:**
  1. **Severity tied to failure cost:**
     - **BLOCKER** (`MISSING_FIELD`, `VAGUE_PRODUCT`, `CONFLICT`, `UNIT_UNCLEAR`, `OUT_OF_RANGE`): Guessing a bolt diameter (`M20` vs `M24`), length (`3000mm` vs `3000cm`?), or conflicting grade (`8.8` vs `SS304`) makes the part physically wrong or unsafe on a tunnel site and shifts price by 2x–10x. Blocks quoting (`NEEDS_CLARIFICATION` or `NEEDS_ENGINEER`).
     - **WARNING** (`ASSUMPTION` approved by an Engineer, or minor optional note): Does not block quoting, as long as it is explicitly recorded and printed on the quotation.
  2. Treat every missing optional field as a BLOCKER, or treat `UNIT_UNCLEAR` as a soft warning.
- **Choice:** Option 1 — cost-of-error severity (`BLOCKER` vs `WARNING`).
- **Why:** A missing coating on `"500 anchor bolt"` or `"length 3000"` without mm/cm can cause structural failure or 10x cost error (`T5.1`, `T5.5`). Conversely, blocking on an optional `threadLength` when `anchorShape`, `diameter`, `totalLength`, `grade`, `coating` are present would stall valid orders (`T5.4`).
- **Cost:** Requires clear severity classification on every rule in `packages/core`.
- **Change my mind:** If a customer's contract legally forbids any assumptions even when approved by an Engineer.

## 3. When May the System Assume a Default (e.g., "Grade 8.8 Unless Stated")?
- **Options:**
  1. **Never automatically.** Only a human (`ENGINEER` or `MANAGER` via `spec:confirm`) can record an explicit `ASSUMPTION` (e.g., *"Assumed Grade 8.8 black finish per standard practice"*), saved as a permanent record and **printed on the customer quotation**.
  2. Let the AI or system silently default missing grades to `8.8` and coatings to `black`.
- **Choice:** Option 1 — zero silent defaults; human-approved `ASSUMPTION` records printed on the quote.
- **Why:** Non-Negotiable Rule #1. Silent defaults hide engineering risk; printing an explicit assumption on the quote transfers clarity to the buyer so they can correct it before PO.
- **Cost:** Extra step for an Engineer to record an assumption when a buyer refuses to clarify.
- **Change my mind:** Never — silent defaults in industrial fasteners cause site failures and disputes.

## 4. Five Separate Emails vs One Grouped Clarification Message
- **Options:**
  1. **One grouped, numbered message per RFQ**, grouped by product, using multiple-choice options where possible and explaining *why* each answer matters (`T5.6`).
  2. Send 5 separate emails (one per missing field or one per line item).
- **Choice:** Option 1 — one grouped, numbered, multiple-choice message edited and sent by a human.
- **Why:** A busy site engineer on a tunnel site will ignore 5 scattered emails, or reply to only 1 of them. One clean numbered checklist (*"1. Anchor Bolts (500 pcs): Please pick Type [L-type / J-type / Plate], Diameter [M16 / M20 / M24]..."*) can be answered in 2 minutes (`T5.6`). And a human **always** reviews/edits before sending—the system never emails customers autonomously.
- **Cost:** We must build a deterministic draft formatter that groups issues cleanly by line.
- **Change my mind:** Never — single grouped messages maximize customer reply rate.

## 5. Merging a Customer Reply Without Losing Old Values
- **Options:**
  1. **Append-only history + targeted update of open issues:** Upload the customer's reply to the same `rfqId`, parse/extract it, match new specs to **only open `spec_issues`** (`status = 'OPEN'`), record the previous value in `spec_history` (or non-destructive `previous_values`), and mark resolved issues `RESOLVED`—never overwriting earlier versions (`T5.7`).
  2. Wipe and replace all `rfq_lines` and `line_specs` from scratch using only the reply text.
- **Choice:** Option 1 — update only open issues and preserve old versions in history.
- **Why:** A customer reply like `"M24, 600 long, grade 8.8, HDG, J type"` does **not** repeat `"500 pcs"` or `"beam forming support"` from email #1! Wiping and replacing would lose the original quantities and earlier audit trail (`T5.7`).
- **Cost:** Slightly more careful merge logic matching reply specs to open issues on existing lines.
- **Change my mind:** Never — losing prior specs on a partial customer reply breaks multi-turn quoting.
