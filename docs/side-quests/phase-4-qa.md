---
tags: [rsmt-project, phase-4, side-quests]
status: active
---

# Phase 4 Side-Quest Q&A

### Q: Why do we build a Fake AI (`FakeLlmAdapter`) alongside the real Gemini API?
- **Answer:** `FakeLlmAdapter` is a small TypeScript function returning pre-recorded JSON with zero network or API calls. It lets us test offline for ₹0 without hitting free-tier limits, and lets us force a deliberate lie in `T4.6` to prove our TypeScript evidence checker catches AI hallucinations.
- **Analogy:** A smoke alarm's "Test" button—you press it to prove the alarm works without setting your kitchen on fire.
- **Links:** [[phase-4]], [[LLM Adapter]]

### Q: Why does `evidence_quote` come before `raw_value` in the JSON, and how does TypeScript verify it?
- **Answer:** LLMs write left-to-right, so forcing `evidence_quote` first anchors the model to the customer's actual text before it picks `raw_value` (or leaves it empty as `missing`). Afterward, plain TypeScript checks that `evidence_quote` actually appears inside the stored `document_blocks.text`.
- **Analogy:** An open-book exam where Box 1 asks you to copy the exact textbook sentence *before* Box 2 asks for your answer—and the teacher checks Box 1 against the textbook.
- **Links:** [[phase-4]], [[Spec Provenance]]

### Q: How do we decide the small batch size (25 rows) when chunking a 140-row Excel sheet?
- **Answer:** Each extracted row outputs ~150–250 words of JSON, so 25 rows (~5,000 words) fits safely under Gemini's output token limit without truncation or skipped rows. `CHUNK_SIZE = 25` is a tunable constant, paired with a row-count reconciliation check (`rowsIn` vs `linesOut`).
- **Analogy:** Carrying 140 bricks in 6 small wheelbarrow trips instead of overloading one trip and dropping bricks along the way.
- **Links:** [[phase-4]]

### Q: How do Engineer corrections work without defeating the purpose of using an LLM, and how are logs kept?
- **Answer:** On a 140-row BOQ, the LLM extracts ~135 clear rows in seconds; the Engineer only reviews the few flagged `NEEDS_REVIEW` rows using the attached `evidence_quote` and cell `location`. Fixes are saved in separate `engineer_value` / `corrected_by_user_id` columns (plus `audit_events`) so the AI's original `raw_value` is never overwritten.
- **Analogy:** An assistant typing up 140 invoices and putting sticky notes only on the 5 unclear ones for you to verify in 30 seconds.
- **Links:** [[phase-4]], [[Spec Provenance]]

### Q: How do we calculate LLM cost per call and per RFQ when Gemini's free tier is ₹0?
- **Answer:** Every Gemini response still returns exact `promptTokenCount` and `candidatesTokenCount` in `usageMetadata`. We multiply those tokens by Gemini's published rate (stored in integer paise) in `llm_calls` per call, and sum `cost_paise` by `rfq_id` to enforce the per-RFQ cost cap.
- **Analogy:** Checking your car's trip odometer and fuel-price chart even when you have a free fuel voucher, so you know the exact cost per trip before scaling up.
- **Links:** [[phase-4]], [[Integer Paise]]
