---
tags: [rsmt-project, phase-1, side-quests]
status: active
---

# Phase 1 Side-Quest Q&A

### Q: Why not just build a web form so customers enter clean measurements instead of parsing messy PDFs and emails?
- **Answer:** Tunnel contractors send urgent Excel BOQs or site emails (`"Pls quote 500 anchor bolt..."`); forcing them into a 10-field form per item loses orders to competitors. We accept messy inputs, extract what's present, and only ask about missing specs.
- **Analogy:** A good tailor measures your suit from a photo or rough note instead of handing you a 5-page government form before taking your order.
- **Links:** [[phase-0]], [[phase-1]]

### Q: How do Git, GitHub Issues, Branches, Commits, and Pull Requests work together?
- **Answer:** `main` is the clean official copy, an Issue is a To-Do sticky note, and a branch is a safe temporary copy where you work. `git add` + `git commit` saves a snapshot, `git push` uploads it, and a Pull Request merges it into `main` (`Closes #N`).
- **Analogy:** Writing a rough draft on a separate copy of a Google Doc, then clicking "Accept Changes" to merge it into the final report and crossing off the sticky note.
- **Links:** [[phase-1]]

### Q: Why keep `.env` separate from `.env.example`?
- **Answer:** `.env.example` is committed to Git with safe placeholder values so teammates know which settings are needed. `.env` holds real passwords/API keys and stays in `.gitignore` so secrets never leak to GitHub.
- **Analogy:** Sharing a blank locker label template (`PIN=____`) with a friend without writing your real ATM PIN on it.
- **Links:** [[phase-1]]

### Q: How do `loadRootEnvFile()`, `z.coerce.number()`, and `safeParse()` work in `env.ts`?
- **Answer:** `loadRootEnvFile()` walks up parent folders to find `.env` when scripts run inside subfolders. `z.coerce.number()` turns `.env` text (`"3001"`) into a number, and `safeParse()` checks all keys cleanly so we can print missing ones and `process.exit(1)`.
- **Analogy:** A bouncer checking your ID, age, and ticket at the door before letting you into the building, instead of kicking you out mid-movie.
- **Links:** [[phase-1]]

### Q: Why does Redis need `noeviction` and `AOF` (`appendonly yes`) when used with BullMQ?
- **Answer:** By default, Redis acts like a cache and deletes old keys when RAM fills up, which would silently delete queued customer RFQ jobs. `noeviction` refuses to drop jobs, and `AOF` writes every job to disk so queues survive container restarts.
- **Analogy:** A restaurant kitchen ticket rail (`noeviction` = never throw away orders when the rail is full; `AOF` = also write each order in a paper logbook in case the power blinks).
- **Links:** [[phase-1]], [[BullMQ Idempotency]]

### Q: What is `AsyncLocalStorage` and how does it carry `requestId`?
- **Answer:** `AsyncLocalStorage` is a built-in Node.js context store that stays attached to a single async request across `await` calls. Middleware stores `requestId` once at the start, and any downstream `getLogger()` call reads it automatically without passing it as a parameter.
- **Analogy:** An invisible backpack strapped to a customer at the entrance—every counter they visit can read their ticket number from the backpack without them repeating it.
- **Links:** [[phase-1]]

### Q: Why store product specs in `JSONB` + fixed SQL columns instead of 10 separate tables or 1 wide table?
- **Answer:** Fixed SQL columns hold shared commercial fields (`sku`, `hsn_code`, `unit_price_paise`) so pricing and search stay in one table, while a GIN-indexed `JSONB` column holds family-specific specs (`bendLength`, `girderType`) validated by Zod.
- **Analogy:** A standard shipping box with the same printed shipping label on the outside (fixed columns), and a flexible inner pouch (`JSONB`) shaped to whatever part is inside.
- **Links:** [[phase-1]], [[Drizzle ORM]]

### Q: Why can't we just feed our 2,000-item catalog to Gemini once instead of using `pgvector` and `pg_trgm`?
- **Answer:** The Gemini API is stateless (blank brain every call), so re-sending 2,000 SKUs burns free-tier tokens and mixes up near-duplicates like `M20` vs `M24`. Instead, `pgvector` (meaning search) + `pg_trgm` (3-letter typo/SKU search) narrow 2,000 rows to Top 5–10 in ~5ms, and `packages/core` checks exact dimensions.
- **Analogy:** Searching a library by asking the librarian for the right shelf (`pgvector` + `pg_trgm`), then reading the exact book spine (`packages/core`), instead of reading every book in the building aloud to an assistant on every question.
- **Links:** [[phase-1]], [[pgvector]], [[pg_trgm]], [[LLM Adapter]]
