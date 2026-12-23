# RFQ & Quotation State Machine

All state transitions are enforced by deterministic code in `packages/core` and persisted in PostgreSQL inside transactions.
**Rule:** The LLM **never** triggers a state transition. Only `system` (deterministic worker/API code), `SALES`, `ENGINEER`, `MANAGER`, or `ADMIN` (per RBAC permissions) can move states.

---

## 1. RFQ Lifecycle States

| State | Meaning |
| :--- | :--- |
| `received` | Raw email/PDF/Excel saved in DB; extraction job enqueued. |
| `parsing` | Worker is extracting text and calling the LLM adapter for structured line items. |
| `needs_clarification` | One or more line items have `missing`, `conflicting`, or ambiguous product families (e.g., `"500 anchor bolt"` or `"200 beam forming support"`). |
| `ready_for_review` | All lines are parsed (or clarified) and matched to candidate SKUs; waiting for `ENGINEER` / `SALES` review. |
| `in_review` | `ENGINEER` has confirmed specs and SKU matches; `SALES` sets HSN/unit prices and drafts the quote. |
| `quoted` | At least one Quotation Version has been created and approved. |
| `cancelled` | Customer withdrew the RFQ or it was closed as invalid/duplicate. |
| `failed` | Unrecoverable technical error after max retries (e.g., corrupted unreadable file). |

### Allowed RFQ Transitions

| From | To | Allowed Role | Trigger / Condition |
| :--- | :--- | :--- | :--- |
| `received` | `parsing` | `system` | Worker picks up extraction job. |
| `parsing` | `needs_clarification` | `system` | Any line has missing required specs, conflicts, or unknown product family. |
| `parsing` | `ready_for_review` | `system` | All lines have required specs and candidate catalog matches. |
| `parsing` | `failed` | `system` | File unreadable or job failed past max retries. |
| `failed` | `parsing` | `SALES`, `ENGINEER` | Manual retry after fixing/re-uploading input. |
| `needs_clarification` | `parsing` | `SALES`, `ENGINEER` | Customer replies with missing details; re-runs extraction/rules. |
| `needs_clarification` | `ready_for_review` | `ENGINEER` | Engineer manually fills/confirms missing specs on behalf of customer. |
| `ready_for_review` | `in_review` | `ENGINEER`, `SALES` | `ENGINEER` confirms specs & catalog SKU (`spec:confirm`, `match:confirm`); `SALES` prepares quote pricing. |
| `in_review` | `quoted` | `system` | Triggered when a linked Quote Version reaches `approved`. |
| `received` / `parsing` / `needs_clarification` / `ready_for_review` / `in_review` | `cancelled` | `SALES`, `MANAGER` | Customer cancels or RFQ is spam/duplicate. |

### Illegal RFQ Moves (Blocked by Code)
- `received -> quoted` (cannot skip parsing and human review)
- `needs_clarification -> quoted` (cannot quote while required specs are missing/conflicting)
- `quoted -> parsing` (immutable once quoted; create a new Quote Version or new RFQ)
- Any transition by `llm` (the LLM only outputs JSON data, never status changes)

---

## 2. Quotation Version Lifecycle States

Each RFQ can have multiple immutable quote versions (`v1`, `v2`, ...).

| State | Meaning |
| :--- | :--- |
| `draft` | Quote lines, integer-paise prices, HSN codes, and GST breakdown calculated; awaiting manager check. |
| `pending_approval` | Sales submitted the draft quote for manager sign-off. |
| `approved` | Manager verified specs, HSN, GST, and margins; PDF generated and locked. |
| `rejected` | Manager sent the draft back to sales with comments (e.g., wrong margin or HSN). |
| `sent` | Approved PDF delivered to customer. |
| `superseded` | Replaced by a newer quote version (`v2`). |

### Allowed Quote Version Transitions

| From                | To                 | Allowed Role       | Trigger / Condition                                                 |
| :------------------ | :----------------- | :----------------- | :------------------------------------------------------------------ |
| `draft`             | `pending_approval` | `sales`            | All lines have confirmed spec, SKU, HSN, and `unitPricePaise > 0`.  |
| `pending_approval`  | `approved`         | `manager`          | Manager approves; locks quote numbers and generates PDF.            |
| `pending_approval`  | `rejected`         | `manager`          | Manager rejects with reason; sales must revise or create new draft. |
| `rejected`          | `pending_approval` | `sales`            | Sales updates price/HSN and resubmits.                              |
| `approved`          | `sent`             | `sales`, `manager` | PDF emailed/downloaded for customer.                                |
| `approved` / `sent` | `superseded`       | `sales`            | A newer version (`v2`) is created for the same RFQ.                 |

### Illegal Quote Moves (Blocked by Code)
- `draft -> approved` by `sales` (segregation of duties: only `manager` can approve)
- `draft -> sent` (cannot send an unapproved quote to a customer)
- `approved -> draft` (approved quotes are immutable; make a new version `v2`)
- `rejected -> sent` (must be fixed and approved first)
