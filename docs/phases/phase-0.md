---
tags: [rsmt-project, phase-0, report, domain]
status: active
---

# Phase 0 Report — Domain, Data & Architecture Agreement

## 1. In Plain Words
Phase 0 defines the shared language, engineering rules, legal state transitions, system architecture, and failure controls **before** a single line of application code is written.
- **Who benefits:**
  - **Sales Engineers & Managers** get a guarantee that the system will ask customers for missing specs instead of guessing, and will never send an unapproved quote.
  - **You (Engineer)** get an exact blueprint to build and explain every module in technical interviews.
---

## 2. Pipeline (Phase 0 Knowledge Flow)
```text
Customer RFQ Text
   │
   ├─► docs/glossary.md        (Shared business, GST & tunnelling vocabulary)
   ├─► docs/spec-dictionary.md (Required vs optional specs + conflict rules)
   ├─► docs/state-machine.md   (Legal RFQ & Quote [[State Machine]] + actor roles)
   ├─► docs/risk-register.md   (Guards against the 5 silent failures & [[Prompt Injection Guardrails]])
   └─► docs/architecture.md    (How api, worker, core, db, Redis & [[LLM Adapter]] fit together)
```

---

## 3. File by File

| File | What it does | Why its own file | Alternative rejected | Calls / Used by | What breaks if deleted |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `docs/decisions/phase-0.md` | Records the 6 THINK FIRST design choices with trade-offs. | Keeps architectural reasoning separate from reference specs. | Burying trade-offs inside README. | Reviewed before Phase 1 coding. | Future you forgets *why* we chose Queue+DB over single HTTP. |
| `docs/glossary.md` | Defines RFQ, SKU, HSN, GSTIN, CGST/SGST/IGST, paise, and all 10 product families. | Non-engineers and CS devs need one shared vocabulary. | Assuming everyone knows Indian GST & tunnelling terms. | Referenced by UI copy, prompts, and docs. | Sales & code disagree on terms like Place of Supply or SDA rock bolt. |
| `docs/spec-dictionary.md` | Tables for all 10 product families (`Required`, `Allowed Values`, `Confirmed by me: NO`) + conflict rules. | Single source of truth for Phase 1 Zod schemas and Phase 3 LLM extraction. | Hardcoding fields directly in JS without domain review. | Drives `packages/shared` & `packages/core`. | LLM guesses missing specs or misses `8.8` vs `SS304` conflicts. |
| `docs/state-machine.md` | Defines RFQ states, Quote states, allowed transitions, actor roles, and illegal moves. | Prevents status bugs and enforces segregation of duties (`sales` vs `manager`). | Free-form status strings in DB. | Drives `packages/core` state-transition guard. | Unapproved `draft` quotes could be sent to customers. |
| `docs/architecture.md` | Component diagram, data flow, and justification for Express, BullMQ, Postgres (`pgvector`+`pg_trgm`), and LLM adapter. | Gives the system-design map before scaffolding workspaces. | Designing ad-hoc as files are created. | Blueprint for Phase 1–6 implementation. | Tight coupling between HTTP handlers, LLM calls, and DB writes. |
| `docs/risk-register.md` | Lists the 5 worst silent failures and their code + human controls. | Forces defensive controls (paise, `sourceText`, idempotency) from day one. | Fixing bugs only after wrong quotes go out. | Drives test cases in Phases 1–5. | Silent ₹ rounding drift, prompt injection, or duplicate line items. |

*(Key functions: None in Phase 0 — no application code was written.)*

---

## 4. One Real Trace (Using the Example RFQ)
Input: `"Pls quote 500 anchor bolt and 200 beam forming support for our tunnel site, urgent."`

1. **Line 1 (`"500 anchor bolt"`):**
   - `docs/glossary.md`: Could be `foundation_anchor_bolt`, `mechanical_anchor`, or `chemical_anchor_stud`.
   - `docs/spec-dictionary.md`: Even if mapped to `foundation_anchor_bolt`, `quantity = 500` is `explicit`, while `anchorShape`, `diameter`, `totalLength`, `grade`, and `coating` are **`missing`**.
   - `"for our tunnel site"` → `inferred` damp/underground exposure (never auto-selected).
2. **Line 2 (`"200 beam forming support"`):**
   - `docs/spec-dictionary.md` (§9): `quantity = 200` is `explicit`, but `"beam forming support"` is **ambiguous** (`telescopic_prop` vs `beam_support_bracket` vs `tunnel_steel_rib`).
3. **`docs/state-machine.md`:**
   - Because required specs are `missing` and Line 2 is ambiguous, `system` moves RFQ from `parsing -> needs_clarification` (never `ready_for_review` or `quoted`).
4. **`docs/risk-register.md`:**
   - Control #1 prevents the LLM from inventing `M20 x 300 HDG` for the anchor bolts.

---

## 5. Failure Table (Phase 0 Risks)

| What can go wrong | What the system / team does | Where you see it |
| :--- | :--- | :--- |
| An engineering value in `spec-dictionary.md` (e.g., max length or grade) is slightly off from company catalog. | Marked `Confirmed by me = NO` so you verify with a real catalog/engineer before locking Phase 1 schemas. | `Confirmed by me` column in `docs/spec-dictionary.md`. |
| Sales tries to skip clarification on `"500 anchor bolt"`. | `state-machine.md` blocks `needs_clarification -> quoted`. | `docs/state-machine.md`. |
| Developer puts floats in DB or lets LLM set HSN. | `risk-register.md` explicitly bans both via integer paise & verified catalog lookup. | `docs/risk-register.md` (#2, #3). |

---

## 6. My Test Sheet (Ready for You to Test)

- **T0.1:** Open `docs/spec-dictionary.md` (§1 Foundation Anchor Bolt). Read `"500 anchor bolt"`.
  - **Expected:** You can list every missing required field (`anchorShape`, `diameter`, `totalLength`, `grade`, `coating`, plus which anchor family it even belongs to).
- **T0.2:** Take `"M20 x 150 hex bolt, 8.8, SS304"` and check `docs/spec-dictionary.md` (§5 & Conflict Rules #1).
  - **Expected:** Identified as a **CONFLICT** because `8.8` is an ISO 898-1 carbon/alloy steel class while `SS304` is austenitic stainless steel (ISO 3506 uses `A2-70`/`A2-80`).
- **T0.3:** Close `docs/architecture.md`, draw the system boxes and arrows on paper from memory, then compare.
  - **Expected:** Your drawing has `apps/web`, `apps/api`, `apps/worker`, `Redis/BullMQ`, `PostgreSQL (pgvector + pg_trgm)`, `packages/core`, `packages/shared`, `packages/db`, and the `LLM Adapter`.
- **T0.4:** Pick two random RFQ states (e.g. `needs_clarification` → `quoted`, or `draft` → `approved` by `sales`) and check `docs/state-machine.md`.
  - **Expected:** Document clearly tells you whether the move is allowed and which role (`system`, `sales`, `manager`) can do it.
- **How to break it on purpose:** Try to trace `"500 anchor bolt"` to `ready_for_review` without filling `diameter` or `grade`—notice how `docs/state-machine.md` and `docs/spec-dictionary.md` forbid it.

---

## 7. Five Interview Questions (With Strong Answers)

1. **Why store money as [[Integer Paise]] instead of `DECIMAL` or JS floats?**
   *Answer:* JS `number` is IEEE-754 binary floating-point, where `0.1 + 0.2 !== 0.3`. Storing integer paise (`₹1 = 100`) keeps all arithmetic exact in both PostgreSQL (`BIGINT`/`INTEGER`) and Node.js without needing a heavy BigDecimal library everywhere.
2. **Why distinguish `explicit`, `inferred`, `missing`, and `conflicting` ([[Spec Provenance]]) instead of just storing extracted values?**
   *Answer:* If an LLM outputs `{ coating: "HDG" }` without provenance, downstream code cannot tell if the customer wrote `"HDG"` or the LLM guessed it from `"tunnel site"`. Requiring verbatim `sourceText` for `explicit` values makes hallucinations deterministically detectable.
3. **Why use PostgreSQL with [[pgvector]] + [[pg_trgm]] instead of adding a separate vector DB like Pinecone?**
   *Answer:* One ACID PostgreSQL instance holds both our relational quote/money tables and hybrid search (semantic `pgvector` + keyword/SKU `pg_trgm`), avoiding cross-database sync bugs and extra infrastructure.
4. **Why separate `apps/api` and `apps/worker` with [[BullMQ Idempotency]] on Redis?**
   *Answer:* PDF/Excel parsing and Gemini free-tier API calls are slow and rate-limited. Offloading them to BullMQ keeps HTTP responses fast, enables exponential-backoff retries, and lets us enforce idempotency keys so retries never duplicate line items.
5. **What is the difference between intra-state and inter-state GST in India, and who decides it in your system?**
   *Answer:* If our company state matches the customer's Place of Supply (from GSTIN state code/delivery address), GST splits 50/50 into CGST + SGST; otherwise, it is IGST. Deterministic code in `packages/core` computes this—never the LLM.

---

## 8. Honest Limits
- No application code, `package.json`, Docker containers, or databases exist yet (Phase 0 is design-only).
- Every engineering row in `docs/spec-dictionary.md` has `Confirmed by me = NO` and must be verified against real catalogs/standards as you build.

---

## 9. Suggested Git Commit & GitHub Workflow
- **Branch:** `docs/phase-0-domain-architecture`
- **Commit message:** `docs(phase-0): add domain glossary, spec dictionary, state machine, architecture, and risk register`

---

## 10. Obsidian Interview Card
- **Elevator Pitch:** In Phase 0, we designed an auditable RFQ-to-Quote system where an LLM only extracts customer specs with verbatim proof, while deterministic code handles engineering conflicts, integer-paise GST math, and role-gated approvals.
- **Trade-off 1 (Accepting messy RFQs vs forcing a web form):** We chose to parse messy PDFs/Excel/emails instead of forcing customers into a web form, accepting extra parser complexity so site buyers don't abandon us for competitors.
- **Trade-off 2 (Queue + Postgres vs single HTTP request):** We chose BullMQ/Redis + PostgreSQL (`pgvector` + `pg_trgm`) over a single synchronous API call, accepting two Node processes to gain rate-limit retries, idempotency, and hybrid search in one ACID DB.
- **Bug / Failure Mode Debugged:** *(To fill in after testing — e.g., verifying that `"M20 x 150 hex bolt, 8.8, SS304"` is caught as a material/grade conflict rather than silently passed to quoting.)*
