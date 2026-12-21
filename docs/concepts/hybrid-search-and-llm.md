---
tags: [rsmt-project, concepts, pgvector, pg_trgm, gemini, obsidian-revision]
status: active
---

# How Gemini, `pgvector`, `pg_trgm`, and `packages/core` Work Together

A plain-English revision note on why we use each piece—and why none of them replaces the others.

---

## 1. The #1 Rule About LLM APIs: Gemini Is Stateless (Zero Memory)
- Unlike the ChatGPT/Gemini website (which hides the fact that it re-sends your chat history on every message), the **Gemini API starts every call with a blank brain**.
- We **cannot** "feed Gemini our 2,000 SKUs once" and expect it to remember them on future RFQs.
- Re-sending 2,000 SKUs on every RFQ would burn free-tier token limits, take 15–30 seconds, and cause Gemini to mix up near-duplicates like `M20` vs `M24`.

---

## 2. What Each Component Actually Does

| Tool | What It Does | Why We Need It | Why NOT Replace It With Another |
| :--- | :--- | :--- | :--- |
| **[[LLM Adapter]] (Gemini API)** | Reads messy customer text into JSON; converts phrases into meaning-numbers (embeddings). | Understands human language, grammar, and engineering synonyms (`"epoxy rod"` ≈ `"chemical anchor"`). | Stateless, slow/expensive if fed 2,000 SKUs every time, and unreliable at math/tax rules. |
| **[[pgvector]]** | Stores meaning-numbers (vectors) in PostgreSQL and finds nearest matches fast. | Narrows 2,000+ catalog items down to Top 5–10 candidates in ~5ms for $0 AI tokens. | **Not** an AI model—cannot read English or parse PDFs; only compares number lists. |
| **[[pg_trgm]]** | Breaks words into 3-letter chunks (trigrams) inside PostgreSQL. | Catches exact SKU codes (`HB-M20X150`), numbers (`M20`), and spelling typos (`"anchr"`). | Misses synonyms with completely different words (`"epoxy rod"` vs `"chemical stud"`). |
| **[[Drizzle ORM]]** | TypeScript-to-SQL translator for PostgreSQL. | Gives autocomplete, readable `.sql` migrations, and native `pgvector`/`pg_trgm` support. | Prisma lacks first-class `pgvector`/`pg_trgm` query methods and forces raw SQL hacks. |
| **`packages/core`** | Pure deterministic TypeScript rules (zero AI). | Verifies exact dimensions (`M20` vs `M24`), flags `MISSING` specs, catches `8.8` vs `SS304` conflicts, computes integer-paise GST. | LLMs are probabilistic and make silent rounding or engineering mistakes. |

---

## 3. How `pg_trgm` Works Under the Hood (Exact Math Example)

When `pg_trgm` indexes a word, it adds **two spaces** to the start and **one space** to the end (to capture prefixes and suffixes), then slides a 3-character window across it.

Compare stored word `"post"` against customer typo `"postt"`:

1. **Break into 3-character trigrams:**
   - `"post"` → padded `"  post "` → `{"  p", " po", "pos", "ost", "st "}` (**5 trigrams**)
   - `"postt"` → padded `"  postt "` → `{"  p", " po", "pos", "ost", "stt", "tt "}` (**6 trigrams**)
2. **Calculate similarity:**
   $$\text{Similarity} = \frac{\text{Shared Trigrams}}{\text{Total Unique Trigrams}}$$
   - **Shared trigrams:** `{"  p", " po", "pos", "ost"}` = **4**
   - **Total unique trigrams:** `{"  p", " po", "pos", "ost", "st ", "stt", "tt "}` = **7**
   - **Score:** $4 \div 7 \approx \mathbf{0.57}$
3. Because PostgreSQL's default similarity threshold is **`0.3`**, a score of **`0.57`** registers as a match!

---

## 4. End-to-End Trace: `"250 pcs epoxy resin rod M20x260"`

1. **Spec Dictionary (`docs/spec-dictionary.md`, ~1 page):** Sent to Gemini as the field-name rulebook (NOT the 2,000-row catalog).
2. **Gemini Language Model:** Extracts `{ quantity: 250, product: "epoxy resin rod", diameter: "M20", length: 260, grade: null, coating: null }`.
3. **Gemini Embedding Model:** Converts `"epoxy resin rod M20x260"` into meaning-numbers `[0.14, -0.42, ...]`.
4. **PostgreSQL (`pgvector` + `pg_trgm` in parallel):**
   - `pgvector` matches `[0.14, -0.42, ...]` to `"Chemical Anchor Stud..."` (same engineering meaning).
   - `pg_trgm` catches exact tokens like `"M20"`, `"260"`, or partial SKU codes.
   - Combined score narrows 2,000 rows → **Top 5–10 candidates** in ~5ms.
5. **Plain TypeScript (`packages/core`):**
   - Checks `specs` (`JSONB`) on those Top 5–10 rows so `M20` beats `M24`.
   - Checks the Spec Dictionary and deterministically marks `grade` and `coating` as **`MISSING`** so sales asks the customer instead of guessing.
