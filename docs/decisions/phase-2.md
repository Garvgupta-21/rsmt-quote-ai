---
tags: [rsmt-project, phase-2, security, decisions]
status: active
---

# Phase 2 — THINK FIRST Decisions

## 1. Server Sessions in an HttpOnly Cookie vs JWT
- **Options:**
  1. **Server-side sessions stored in PostgreSQL** (`sessions` table) with an opaque random token inside an `HttpOnly` cookie
  2. **Stateless JWT** (signed JSON Web Token stored in `localStorage` or a cookie)
- **Choice:** Option 1 — Server sessions in PostgreSQL + `HttpOnly` cookie.
- **Why:** Look at the three interview scenarios:
  - **Logout:** With a server session, deleting the row in `sessions` logs the user out **instantly**. A stateless JWT stays valid until it expires unless you build a token blocklist (which recreates a session store anyway).
  - **Stolen tokens:** An `HttpOnly` cookie cannot be read by JavaScript (`document.cookie`), protecting against XSS theft. If a session is compromised, an admin deletes that row and kicks the attacker out immediately.
  - **Role changes (`T2.4`):** Because `authenticate` looks up `sessions` joined with `users` on every request, changing a user's role from `SALES` to `MANAGER` takes effect on their **very next request**—whereas a JWT keeps the old role until expiry.
- **Cost:** One fast indexed DB query per authenticated HTTP request (solvable later with Redis session caching if needed).
- **Change my mind:** If we had 10+ independent microservices with no shared database and needed zero-lookup edge verification.

## 2. Role Checks (`isManager`) vs Permission Checks (`quote:approve`)
- **Options:**
  1. **Permission-based checks (`requirePermission("quote:approve")`)** backed by one central Role → Permissions map
  2. **Hardcoded role checks (`requireRole("MANAGER")`)** scattered across routes
- **Choice:** Option 1 — Permission-based checks (`requirePermission`).
- **Why:** When a 5th role appears (for example, `AUDITOR` who needs `rfq:read`, `quote:read`, and `audit:read`, or `SENIOR_SALES` who can `quote:draft` + `rfq:upload`), with role checks you must hunt through every route file and edit `if (role === "ADMIN" || role === "AUDITOR")`. With a single permission map, you add **one entry** for the new role in one file and zero routes change.
- **Cost:** Slightly more upfront naming discipline (`resource:action` strings).
- **Change my mind:** Never — permission maps are strictly easier to maintain and audit as teams grow.

## 3. Where Must Authorization Checks Live: Route, Service Layer, Database, or UI?
- **Options:**
  1. **Enforce at Route middleware (`requirePermission`) + Service/Core layer (`canApprove`)**, with UI hiding buttons only for convenience
  2. **UI-only checks** (hiding the "Approve" button in React) or **Database Row-Level Security (RLS) only**
- **Choice:** Option 1 — Route middleware (`requirePermission`) + Service/Core layer (`canApprove`), plus UI hiding for UX only.
- **Why:**
  - **UI is convenience, NEVER security:** Anyone can bypass React buttons using `curl` (`T2.2`).
  - **Route middleware** blocks unauthorized roles before any handler runs (`401` / `403`).
  - **Service / `packages/core` layer** enforces record-level rules (`canApprove(user, quote)`) that depend on database data (like *who created this quote*), even if a job or internal function calls it without Express.
  - **Database RLS** is great for multi-tenant SaaS isolation, but adds complex Postgres session-variable plumbing for a single-company internal tool.
- **Cost:** Both Express routes and core/service functions must accept `user` context.
- **Change my mind:** If we turned this into a multi-tenant SaaS where Tenant A and Tenant B share tables and we wanted DB-level tenant isolation via Postgres RLS.

## 4. Quote Creator Cannot Approve Their Own Quote: Role Rule or Record-Level Rule?
- **Options:**
  1. **Record-level rule (`canApprove(user, quote)`)** in `packages/core`
  2. **Role-only rule** (`requirePermission("quote:approve")`)
- **Choice:** Option 1 — Record-level rule (`canApprove(user, quote)`) *on top of* the role permission check.
- **Why:** Even if a `MANAGER` has the `quote:approve` permission, they must **not** approve a quote where `quote.createdByUserId === user.id` (segregation of duties — prevents one person from inventing a 90% discount and approving it themselves). A role check only knows *who you are*; only a record-level rule compares `user.id` against `quote.createdByUserId`.
- **Cost:** Approval endpoints must load the target `quote` record before checking `canApprove`.
- **Change my mind:** Never — role checks alone cannot express ownership/creator constraints.
