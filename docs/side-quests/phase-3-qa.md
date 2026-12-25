---
tags: [rsmt-project, phase-3, side-quests]
status: active
---

# Phase 3 Side-Quest Q&A

### Q: Can an attacker change the first few bytes of a file to fool magic-byte detection?
- **Answer:** Yes, someone can type `%PDF-1.4` at the top of a `.txt` file to pass Layer 1 (magic bytes). That's why we use 3 layers: (1) magic bytes stop lazy spoofs in <1ms, (2) the strict parser (`pdf-parse`/`exceljs`) in the worker rejects fake internal structure with `UnrecoverableError`, and (3) uploaded files are never executed—only plain text is extracted.
- **Analogy:** Checking a book's cover at the door (magic bytes) stops obvious mistakes, while the librarian inside (`pdf-parse`) opens page 1 and rejects it if the pages aren't real math.
- **Links:** [[phase-3]], [[Prompt Injection Guardrails]]
