---
tags: [rsmt-project, phase-0, architecture, decisions]
status: active
---

# Phase 0 — THINK FIRST Decisions

## 1. Customer Input & Sales Output: Structured Intake vs Raw Email-to-PDF
- **What a customer sends vs what sales needs back (manual workflow today):**
  A customer (site engineer or procurement officer) sends an email, WhatsApp/PDF, or Excel BOQ like: *"Pls quote 500 anchor bolt and 200 beam forming support for our tunnel site, urgent."* Today, a sales engineer reads the text, guesses or calls the customer for missing diameter/length/grade/coating, looks up the internal Excel catalog, checks HSN codes and intra-state vs inter-state GST (CGST+SGST vs IGST), types a quotation in Word/Excel, gets manager sign-off, and emails a PDF.
- **Options:**
  1. Ingest raw messy inputs (PDF, Excel, email text), extract structured line items with explicit source quotes, flag missing/ambiguous specs for clarification, and generate a versioned quote PDF only after human confirmation.
  2. Require customers to fill out a rigid web form before accepting any RFQ.
- **Choice:** Option 1 — accept messy PDF, Excel, and email text, and use structured extraction + human-in-the-loop review.
- **Why:** Tunnelling and construction buyers send urgent BOQs from site in whatever format they have; forcing a web form loses deals, whereas extracting + flagging missing specs preserves speed without guessing.
- **Cost:** We must build multi-format parsers, an untrusted-input extraction pipeline, and a clarification/review UI.
- **Change my mind:** If 100% of customers were already using a standardized ERP procurement portal.

## 2. Required vs Optional Specs per Product Family: Strict Minimal Gate vs Full Engineering Sheet
- **Options:**
  1. Mark only specs that **change the price or make the part physically wrong/unmanufacturable** as `Required = YES`, and keep everything else `Required = NO`.
  2. Require every catalog attribute (packaging, brand preference, tolerance class, test certificate format) before matching.
- **Choice:** Option 1 — only price-changing or part-defining specs are required.
- **Why:** Requiring non-essential fields stalls quotes on every RFQ; conversely, skipping a required field like diameter, length, grade, or coating on `"500 anchor bolt"` causes wrong pricing or unsafe parts on site.
- **Cost:** Sales must occasionally double-check optional customer notes (e.g., special packing) during human review.
- **Change my mind:** If a customer's contract legally requires every optional field (like EN 10204 3.1 mill test certificates) to be priced upfront.

## 3. Spec Provenance: 4-State Classification (`explicit`, `inferred`, `missing`, `conflicting`) vs Plain Key-Value Map
- **Options:**
  1. Tag every spec field with one of four states: `explicit` (with exact verbatim `sourceText`), `inferred` (derived from context, never auto-approved), `missing` (absent), or `conflicting` (contradictory values in the same line).
  2. Store a simple `{ diameter: "M20", grade: "8.8" }` JSON object.
- **Choice:** Option 1 — 4-state [[Spec Provenance]] classification with verbatim `sourceText`.
- **Why:** Enforces Non-Negotiable Rule #1 (never invent a spec). Example in this domain:
  - **Missing:** `"500 anchor bolt"` → `type`, `diameter`, `length`, `grade`, `coating` are all `missing`.
  - **Inferred:** `"for our tunnel site"` → `applicationEnvironment = "tunnelling"` (or corrosion exposure inferred as damp/underground), which is flagged as `inferred` so a human must confirm before quoting HDG vs SS304.
  - **Conflicting:** `"M20 x 150 hex bolt, 8.8, SS304"` → `8.8` is a carbon/alloy steel property class (ISO 898-1), while `SS304` is austenitic stainless steel (ISO 3506, which uses `A2-70`/`A2-80`). Both cannot be true simultaneously → `conflicting`.
- **Cost:** Larger JSON/DB schema and extra UI badges to display provenance.
- **Change my mind:** Never — without provenance, an LLM hallucination looks identical to a customer-written spec.

## 4. RFQ & Quote State Machine: Explicit Role-Gated Transitions vs Free Status Dropdown
- **Options:**
  1. Enforce a strict state machine in `packages/core` where every transition specifies allowed `from -> to` states and the required actor role (`system`, `sales`, `manager`).
  2. Allow any logged-in user to change an RFQ's status dropdown freely.
- **Choice:** Option 1 — explicit role-gated [[State Machine]].
- **Why:** Enforces Non-Negotiable Rules #2 and #6: the LLM never changes status, and a quotation cannot go from `draft` to `sent` without `manager` approval (preventing unapproved prices or wrong GST from reaching a customer).
- **Cost:** Every new workflow step requires updating the transition table and tests.
- **Change my mind:** Never — unguarded status changes are a classic audit and pricing-leak bug.

## 5. Silent Failure Controls: Deterministic Guards + Human Checkpoints vs LLM-Only Confidence Scores
- **Options:**
  1. Combine deterministic code checks (unit conversion, integer-paise GST math, conflict rules, idempotency keys, source-quote verification) with mandatory human confirmation before quote approval.
  2. Rely on LLM self-reported confidence scores (e.g., `confidence > 0.85`) to auto-approve lines.
- **Choice:** Option 1 — deterministic guards + mandatory human confirmation.
- **Why:** LLMs are confidently wrong on arithmetic, GST rules, and domain conflicts (`8.8` + `SS304`). Five silent failures (hallucinated specs, float rounding in [[Integer Paise]], wrong IGST vs CGST/SGST, [[Prompt Injection Guardrails]] bypasses inside customer PDFs, and duplicate [[BullMQ Idempotency]] failures) can only be stopped by code + human sign-off.
- **Cost:** Quotes are not 100% zero-touch autonomous; a human always clicks confirm.
- **Change my mind:** Never — in industrial B2B quoting, one wrong decimal or steel grade costs lakhs.

## 6. Execution Architecture: Queue (BullMQ/Redis) + Relational DB (PostgreSQL) vs Single HTTP Request / Autonomous Agent
- **Options:**
  1. Async job queue (BullMQ on Redis) + PostgreSQL (`pgvector` + `pg_trgm`), where `apps/api` persists the RFQ and enqueues jobs, and `apps/worker` runs idempotent extraction/matching steps.
  2. One synchronous HTTP request or a single autonomous LLM agent loop doing parsing, DB writes, GST math, and PDF generation.
- **Choice:** Option 1 — Queue + Relational DB.
- **Why:** Parsing large PDFs/Excels and calling Gemini free-tier APIs (which have strict RPM/TPM rate limits) takes seconds to minutes and can fail/retry. A queue prevents HTTP timeouts, enables rate-limit-safe retries, and guarantees Rule #5 (every job is safe to run twice via [[BullMQ Idempotency]] keys and DB transactions). PostgreSQL gives ACID transactions for money/versions plus [[pgvector]] + [[pg_trgm]] for hybrid catalog search in one database.
- **Cost:** Two backend processes (`apps/api` and `apps/worker`) plus Redis to run locally.
- **Change my mind:** If RFQs were always 1-line plain text under 100ms with no external API rate limits.