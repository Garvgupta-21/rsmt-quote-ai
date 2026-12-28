---
tags: [rsmt-project, phase-0, phase-1, glossary]
status: active
---

# Domain & System Glossary

Plain-English definitions of every business, tax, engineering, and system term used in this project.

---

## 1. Business & Quoting Terms

| Term                             | Plain-English Meaning                                                                                                                                            |
| :------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **RFQ (Request for Quotation)**  | A customer's message, PDF, or spreadsheet asking *"How much will these items cost and when can you deliver?"*                                                    |
| **BOQ (Bill of Quantities)**     | A structured table (often Excel or PDF) listing item descriptions, units, and quantities for a construction or tunnel project.                                   |
| **Quotation (Quote)**            | Our formal price offer sent back to the customer, including unit rates, GST breakdown, validity date, and delivery terms.                                        |
| **Quotation Version**            | An immutable snapshot of a quote (`v1`, `v2`, ...). If a customer negotiates a price or changes a quantity, we create a new version instead of overwriting `v1`. |
| **SKU (Stock Keeping Unit)**     | A unique internal code for one exact sellable product in our catalog (e.g., `HB-M20X150-88-HDG`).                                                                |
| **MOQ (Minimum Order Quantity)** | The smallest quantity of an item the factory will sell or fabricate in one order.                                                                                |
| **Lead Time**                    | How many days it takes to manufacture or dispatch the items after order confirmation.                                                                            |
| **Clarification Request**        | A structured list of questions sent back to the customer when their RFQ is missing required specs or is ambiguous (e.g., `"500 anchor bolt"`).                   |

---

## 2. Indian GST & Money Terms

| Term                                                     | Plain-English Meaning                                                                                                                                                                      |
| :------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Paise**                                                | 1/100th of an Indian Rupee (₹1 = 100 paise). All money in our database and calculations is stored as **integer paise** to avoid floating-point rounding bugs.                              |
| **HSN (Harmonized System of Nomenclature)**              | A 4-to-8 digit government product code used in India to classify goods and determine the legal GST tax rate (e.g., `7318` for bolts/nuts/washers, `7308` for fabricated steel structures). |
| **GSTIN (Goods and Services Tax Identification Number)** | A 15-character tax ID for a registered Indian business. The **first 2 digits** identify the state (e.g., `27` = Maharashtra, `29` = Karnataka).                                            |
| **Place of Supply**                                      | The state where the goods are delivered. Comparing our company's state vs the Place of Supply decides which GST type applies.                                                              |
| **CGST (Central GST)**                                   | The central government's half of the tax on **intra-state** sales (same state: e.g., 18% GST = 9% CGST + 9% SGST).                                                                         |
| **SGST (State GST)**                                     | The state government's half of the tax on **intra-state** sales (matched 50/50 with CGST).                                                                                                 |
| **IGST (Integrated GST)**                                | The single combined tax charged on **inter-state** sales (different states: e.g., 18% IGST).                                                                                               |

---

## 3. Tunnelling, Fastener & Steel Product Terms

| Term                        | Plain-English Meaning                                                                                                                                                                                       |
| :-------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Foundation Anchor Bolt**  | A heavy steel bolt embedded into concrete foundations (often bent into an **L-shape**, **J-shape**, or welded to an **anchor plate**) to hold machinery or steel columns.                                   |
| **Mechanical Anchor**       | A fastener inserted into a pre-drilled concrete/rock hole that expands mechanically (wedge, sleeve, or drop-in) when tightened.                                                                             |
| **Chemical Anchor Stud**    | A threaded steel rod glued into concrete or rock using a two-part resin/epoxy capsule or injection mortar.                                                                                                  |
| **Rock Bolt**               | A long tensioned steel bar drilled into tunnel walls or roofs to hold fractured rock together and prevent cave-ins (types: **SDA** self-drilling, **SN** grouted rebar, **Swellex** expandable, **Resin**). |
| **Hex Bolt / Nut / Washer** | Standard six-sided industrial fasteners, matched nuts, and load-distributing flat/spring washers.                                                                                                           |
| **Bearing Plate**           | A thick steel plate (flat or domed) placed under a rock bolt nut or structural column to spread the clamping load over a wider area.                                                                        |
| **Lattice Girder**          | A 3D triangular or 4-bar welded steel truss arch used as primary support in NATM (New Austrian Tunnelling Method) tunnels before spraying shotcrete.                                                        |
| **Steel Rib**               | A heavy rolled steel beam (like ISMB or H-beam) bent into a horseshoe or circular arch to support tunnel ceilings.                                                                                          |
| **Formwork / Beam Support** | Temporary or permanent steel props, brackets, or jacks that hold up beams and wet concrete slabs/tunnel linings. Note: `"beam forming support"` is ambiguous and could mean props, brackets, or ribs.       |
| **Custom Fabricated Part**  | Any non-standard steel part built from a customer's engineering drawing (plates, brackets, stiffeners, gussets, embedments).                                                                                |

---

## 4. Engineering Spec & System Terms

| Term                         | Plain-English Meaning                                                                                                                                                                                                                                 |
| :--------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Diameter (`M`-size)**      | Metric thread outer diameter in millimeters (e.g., `M20` = 20 mm nominal diameter).                                                                                                                                                                   |
| **Property Class / Grade**   | Strength rating of steel. Carbon/alloy bolts use ISO 898-1 classes like `4.6`, `8.8`, `10.9`; stainless steel bolts use ISO 3506 classes like `A2-70` (SS304) or `A4-80` (SS316); structural steel uses `E250`/`E350` (IS 2062); rebar uses `Fe500D`. |
| **Surface Coating / Finish** | Corrosion protection: **Black/Self** (bare/oiled), **ZP** (zinc-plated, indoor), **HDG** (hot-dip galvanized, outdoor/tunnel), **PTFE/Xylan** (chemical/high-corrosion), or **Stainless** (`SS304`/`SS316`).                                          |
| **Explicit Spec**            | A spec value directly written in the customer's RFQ, stored with its exact verbatim `sourceText`.                                                                                                                                                     |
| **Inferred Spec**            | A spec guessed or implied from context (e.g., `"tunnel site"` implies damp corrosion exposure), **never** treated as confirmed without human sign-off.                                                                                                |
| **Missing Spec**             | A required spec not present anywhere in the customer's text.                                                                                                                                                                                          |
| **Conflicting Spec**         | Two values in the same line item that contradict each other physically or by standard (e.g., `8.8` carbon-steel class + `SS304` stainless steel).                                                                                                     |

---

## 5. Architecture & Tech Terms (Phase 1)

| Term | Plain-English Definition |
| :--- | :--- |
| **Monorepo & `pnpm` Workspaces** | One shared repository holding `apps/*` and `packages/*`, linked locally via `workspace:*` so shared schemas update everywhere at once. |
| **Strict TypeScript** | Compiler settings (`strict: true`, `noUncheckedIndexedAccess: true`) that catch type mismatches and possibly-empty array reads before code runs. |
| **[[Drizzle ORM]]** | A thin TypeScript-to-SQL translator that gives type safety, readable `.sql` migrations, and native PostgreSQL `pgvector`/`pg_trgm` support. |
| **`JSONB` & GIN Index** | A flexible PostgreSQL JSON column (`specs`) paired with a fast textbook-style index (`GIN`) for searching family-specific product attributes. |
| **[[pgvector]]** | A PostgreSQL extension that stores AI meaning-numbers (embeddings) to find semantically similar catalog items in milliseconds. |
| **[[pg_trgm]]** | A PostgreSQL extension that splits words into 3-character chunks (trigrams) to match exact SKU tokens and spelling typos (e.g., `"anchr"` → `"anchor"`). |
| **Redis (`noeviction` + `AOF`)** | In-memory job queue store configured to never drop queued jobs when full (`noeviction`) and to log every job to disk (`AOF`). |
| **`AsyncLocalStorage`** | Node.js request-scoped context storage that carries `requestId` across `async/await` calls so every log line includes it automatically. |
| **[[LLM Adapter]]** | A thin swappable interface wrapping the AI provider (`@google/genai` Gemini free tier) so business logic never depends on one vendor SDK. |

---

## 6. Auth & RBAC Terms (Phase 2)

| Term | Plain-English Definition |
| :--- | :--- |
| **[[Argon2id]]** | A modern, memory-hard password hashing algorithm that mixes a random salt and heavy RAM work so leaked password hashes cannot be cracked easily. |
| **[[HttpOnly Cookie]]** | A browser cookie that cannot be read by JavaScript (`document.cookie`), protecting the session token from XSS theft. |
| **[[RBAC & Permission Matrix]]** | Role-Based Access Control where routes check granular permissions (`quote:approve`) mapped from a single central Role → Permissions table. |
| **`401` vs `403`** | `401 Unauthorized` means "you are not logged in / invalid session"; `403 Forbidden` means "I know who you are, but your role lacks permission." |
| **[[Record-Level Rule]]** | An authorization check on a specific database row (e.g., `canApprove` blocks a `MANAGER` from approving a quote they created themselves). |
| **Default-Deny Startup Guard** | A boot-time check (`assertAllRoutesProtected`) that refuses to start the server if any Express route forgot to declare a permission or `publicRoute()`. |
| **Rate Limiting** | Throttling repeated requests (e.g., max 5 login attempts per 5 minutes per IP → `429 Too Many Requests`) to stop brute-force password guessing. |

---

## 7. Async Queues & Document Parsing Terms (Phase 3)

| Term | Plain-English Definition |
| :--- | :--- |
| **`202 Accepted`** | An HTTP status meaning "I saved your file and started background work; poll for the result" (instead of making the browser wait 60s). |
| **Magic Bytes (`file-type`)** | The hidden signature bytes at the start of a real file (e.g., `%PDF`), checked so a renamed `.txt` file cannot pretend to be a PDF. |
| **[[StorageAdapter]]** | A swappable file-storage interface (`save`, `read`, `exists`) backed by local disk now and S3-compatible object storage later. |
| **[[BullMQ Idempotency]]** | Designing background jobs with deterministic `jobId`s (using `-`, never `:`) and atomic `DELETE + INSERT` transactions so running twice never duplicates rows. |
| **`UnrecoverableError`** | A BullMQ error wrapper telling the queue "do NOT retry this job" for permanent failures like password-protected PDFs. |
| **`UPLOADED` Sweeper** | A periodic background check that finds `UPLOADED` documents left behind during a Redis outage and enqueues them once Redis recovers. |
| **`NEEDS_OCR`** | A `document_blocks` flag emitted when a PDF page has almost no selectable text layer (i.e., it is a scanned image). |

---

## 8. LLM Extraction, Evidence & Guardrail Terms (Phase 4)

| Term | Plain-English Definition |
| :--- | :--- |
| **Evidence-First Schema** | Ordering JSON fields as `evidence_quote -> block_id -> reason -> raw_value -> status` so the AI grounds on customer text before guessing a value. |
| **Evidence Check** | Deterministic substring verification (`verifyEvidenceQuote`) confirming the AI's `evidence_quote` literally appears in that `document_blocks` row. |
| **Unit Normalizer** | Pure TypeScript functions converting `"2 dozen"`, `"3 mtr"`, `"1.5 MT"`, `"M20x150"` into standard units (`24 pcs`, `3000 mm`, `1500 kg`) while keeping `raw_value`. |
| **Row Reconciliation** | Comparing `expectedTableDataRows` from Excel against `linesExtracted` so truncated/dropped rows trigger a visible warning (`T4.4`). |
| **`llm_calls` Ledger** | Database log tracking prompt version, model, tokens, latency, integer-paise cost, and outcome (`success`, `retried_success`, `cost_capped`) per RFQ. |
| **[[Prompt Injection Guardrails]]** | Multi-layer defense (`<untrusted_rfq_blocks>` tags + Zod schema with no `price`/`status` fields + plain-code verification) blocking hidden instructions in PDFs. |

---

## 9. Rule Engine & Clarification Terms (Phase 5)

| Term | Plain-English Definition |
| :--- | :--- |
| **`BLOCKER` vs `WARNING`** | A `BLOCKER` stops quoting (`MISSING_FIELD`, `VAGUE_PRODUCT`, `CONFLICT`, `UNIT_UNCLEAR`, `OUT_OF_RANGE`); a `WARNING` (`ASSUMPTION`) lets quoting proceed with printed disclosure. |
| **Clarification Draft** | One grouped, numbered, multiple-choice message per RFQ asking for all missing/ambiguous specs—always edited and sent by a human, never auto-sent. |
| **Non-Destructive Reply Merge** | Uploading a customer's reply to the same RFQ updates only `OPEN` issues and appends old values into `line_specs.previous_values` history (`T5.7`). |

---

## 6. User Roles & Access Control (Phase 2)

| Role / Term | Plain-English Definition |
| :--- | :--- |
| **RBAC (Role-Based Access Control)** | Security system where users are assigned a role (`SALES`, `ENGINEER`, `MANAGER`, `ADMIN`), and each route checks a specific permission (like `quote:approve`) before running. |
| **`SALES`** | Commercial user who uploads RFQs (`rfq:upload`), sends customer clarifications (`clarification:send`), and drafts price quotes (`quote:draft`). |
| **`ENGINEER`** | Technical user who uploads RFQs (`rfq:upload`), confirms engineering specs (`spec:confirm`), sends technical clarifications, and confirms catalog SKU matches (`match:confirm`). |
| **`MANAGER`** | Approver who reviews and approves/rejects quotes (`quote:approve`) and reads audit logs (`audit:read`)—never allowed to approve a quote they created themselves. |
| **`ADMIN`** | System maintainer who edits catalog items (`catalog:edit`), updates HSN tax codes (`hsn:edit`), manages user roles (`user:manage`), and reads audit logs. |

---

## 7. File Upload & Background Queue Terms (Phase 3)

| Term | Plain-English Definition |
| :--- | :--- |
| **[[StorageAdapter]]** | A pluggable file-storage wrapper (`save`, `read`, `exists`) so we save uploads to local disk today and can switch to Amazon S3 later in one file. |
| **Magic Bytes** | The secret signature bytes at the very start of a real file (e.g., `%PDF` for PDFs), checked by `file-type` so fake renamed files (`.txt` → `.pdf`) are rejected. |
| **`202 Accepted`** | HTTP status meaning *"I received and saved your file, and a background worker is processing it—poll `GET /rfqs/:id` for progress."* |
| **SHA-256 Deduplication** | Computing a 64-character cryptographic fingerprint of file bytes so uploading the exact same file twice to one RFQ skips duplicate processing. |
| **Sweeper** | A periodic background check that finds `UPLOADED` documents stuck in PostgreSQL (e.g., if Redis was down during upload) and re-queues them once Redis returns. |

---

## 8. LLM Extraction & Verification Terms (Phase 4)

| Term | Plain-English Definition |
| :--- | :--- |
| **[[Evidence-First Schema]]** | Ordering JSON fields as `evidence_quote` → `block_id` → `reason` → `raw_value` so the LLM quotes customer text before guessing a value. |
| **[[Non-Destructive Correction]]** | Saving an Engineer's fix in `engineer_value` alongside the AI's original `raw_value` instead of overwriting what the customer sent. |
| **[[Cost Cap (`llm_calls`)]]** | A ledger logging every LLM call's tokens, latency, and paise cost, blocking further AI calls on an RFQ once `MAX_LLM_COST_PAISE_PER_RFQ` is reached. |
| **Deterministic Unit Normalizer** | Pure TypeScript regex/math functions (`packages/core/src/normalizer.ts`) that convert `"2 dozen"` → `24 pcs` or `"3 mtr"` → `3000 mm` while keeping `raw_value` intact. |
| **Substring Evidence Verification** | A plain-code check (`verifyEvidenceQuote`) that drops any AI-extracted spec whose `evidence_quote` does not literally appear in the claimed `document_blocks` row. |
| **Row-Count Reconciliation** | Counting Excel `dataRows` sent into the LLM vs `lines` returned out, raising a visible warning if any rows were dropped (`T4.4`). |
| **Versioned Prompt & Fake Provider** | Storing prompts in `prompts/extract-specs.v1.md` (tracked in `llm_calls`) and providing `FakeLlmAdapter` behind `LlmAdapter` for ₹0 offline testing. |
