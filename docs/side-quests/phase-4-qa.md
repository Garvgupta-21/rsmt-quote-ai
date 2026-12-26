---
tags: [rsmt-project, phase-4, side-quests]
status: active
---

# Phase 4 Side-Quest Q&A

### Q: Why does `POST /rfqs` check both `(rfqId, sha256)` and a 5-minute `(userId, sha256)` window instead of blocking `sha256` globally?
- **Answer:** `(rfqId, sha256)` prevents re-attaching the same file to an existing RFQ, while the 5-minute `(userId, sha256)` check (overridable with `?force=true`) stops accidental double-clicks from creating duplicate RFQs and wasting LLM tokens—without blocking a user from reusing a standard template next week.
- **Analogy:** A vending machine ignoring a second coin tap within 5 seconds so you don't accidentally buy two identical sodas, while still letting you buy another one tomorrow.
- **Links:** [[phase-3]], [[phase-4]], [[codebase-map]]

### Q: Why did `FakeLlmAdapter` extract our 11 sample files accurately even without calling Gemini?
- **Answer:** `FakeLlmAdapter` uses deterministic regex rules tailored to our synthetic `samples/` phrases and wraps them in the exact same JSON shape (`evidence_quote`, `block_id`, `reason`, `raw_value`, `status`). Real messy customer emails require `LLM_PROVIDER=gemini` with a live Gemini API key.
- **Analogy:** Using a crash-test dummy to verify seatbelts and airbags (`packages/core` evidence check + normalizer) for ₹0 before putting a real driver (`GeminiLlmAdapter`) behind the wheel.
- **Links:** [[phase-4]], [[LLM Adapter]]
