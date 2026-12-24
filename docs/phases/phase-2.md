---
tags: [rsmt-project, phase-2, report, security]
status: active
---

# Phase 2 Report — Login, Sessions & Role-Based Access Control (RBAC)

> [!NOTE]
> For architecture trade-offs, see [[phase-2|Phase 2 Decisions]]. For definitions, see [[glossary]].

---

## 1. In Plain Words
Phase 2 locks down the entire API **before** any business endpoint (RFQ upload, catalog edit, quote approval) exists. Users log in with email + password, get a random session token stored in PostgreSQL (hashed with SHA-256) inside an `HttpOnly` cookie, and every route enforces a granular permission (`quote:approve`, `user:manage`, etc.)—refusing to even start the server if a developer forgets to protect a route.
- **Who benefits:**
  - **Managers & Admins** get segregation of duties (`canApprove` blocks creators from approving their own quotes) and an immutable `audit_events` trail of every login, failed login, role change, and denied request.
  - **You (Engineer)** get an interview-ready security architecture where role changes take effect immediately.

---

## 2. Pipeline (Request Authentication & Authorization Flow)
```text
HTTP Request (Cookie: rsmt_session=<raw>)
  │
  ▼
apps/api/src/middleware/requestContext.ts  (binds x-request-id in AsyncLocalStorage)
  │
  ▼
apps/api/src/middleware/auth.ts :: authenticate()
  ├─► No cookie or expired session? ─► audit_events ("auth.unauthenticated") ─► 401
  └─► SHA-256(cookie) -> JOIN sessions + users (reads live role!) ─► req.user
        │
        ▼
apps/api/src/middleware/auth.ts :: requirePermission("user:manage")
  ├─► Role lacks permission? ─► audit_events ("auth.forbidden") ─► 403
  └─► Allowed ─► Route Handler (e.g. admin.ts / auth.ts)
                   └─► Business logic uses packages/core/src/rbac.ts :: canApprove(user, quote)
```

---

## 3. File by File

| File | What it does (Plain English) | Why its own file | Alternative rejected | Calls / Called by | What breaks if deleted |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `packages/db/src/schema.ts` | Adds `users` and `sessions` (`tokenHash`, `userId` cascade, `expiresAt`). | Single SQL schema for auth tables. | Storing sessions only in RAM. | Used by `auth.ts`, `admin.ts`, `seed-users.ts`. | Logins & sessions fail. |
| `packages/db/src/password.ts` | Hashes & verifies passwords using [[Argon2id]] (64 MiB memory cost). | Keeps native C++ `argon2` out of `packages/shared` (browser-safe). | Putting `argon2` in `shared` or using MD5/SHA256 for passwords. | Called by `seed-users.ts` & `routes/auth.ts`. | Plaintext or weak passwords. |
| `packages/db/src/seed-users.ts` | Reads `DEMO_*_PASSWORD` from `.env` and seeds 1 user per role idempotently. | Never hardcodes passwords in Git. | Hardcoding `"password123"` in code. | Run via `pnpm db:seed:users`. | No demo users to test with. |
| `packages/shared/src/rbac.ts` | Single `ROLE_PERMISSIONS` map (`SALES`, `ENGINEER`, `MANAGER`, `ADMIN`). | One central file to update when a 5th role is added. | Scattering `if (role === ...)` in routes. | Used by `core` & `api`. | Role checks drift across files. |
| `packages/core/src/rbac.ts` | `canApprove(user, quote)` — blocks approval if `user.id === quote.createdByUserId`. | Pure record-level rule testable without Express/DB. | Checking only `quote:approve` role. | Used by quote approval service (Phase 5). | Managers can approve own quotes. |
| `apps/api/src/services/audit.ts` | `recordAuditEvent()` writes security events with active `requestId`. | Centralizes audit DB inserts. | Duplicating `db.insert(auditEvents)` everywhere. | Called by `auth.ts` & `admin.ts`. | Denied/login events go unrecorded. |
| `apps/api/src/middleware/auth.ts` | `authenticate`, `createRequirePermission`, `publicRoute`, and `assertAllRoutesProtected`. | Enforces `401`/`403` + default-deny at boot (`T2.5`). | Manual checks inside each route. | Mounted on routes & `index.ts`. | Unprotected routes slip into prod. |
| `apps/api/src/routes/auth.ts` | `POST /auth/login` (rate-limited), `POST /auth/logout`, `GET /auth/me`. | Handles session lifecycle & `HttpOnly` cookie. | Stateless JWTs. | Mounted in `index.ts`. | Users cannot log in or out. |
| `apps/api/src/routes/admin.ts` | `GET /admin/audit-events` (`audit:read`) & `PATCH /admin/users/:id/role` (`user:manage`). | Lets Admin change roles live (`T2.4`) & inspect logs. | SQL edits in `psql` for role changes. | Mounted in `index.ts`. | Cannot change roles or view audit log. |

### Key Functions Walked Through
1. **`authenticate()` (`apps/api/src/middleware/auth.ts`):** Checks `rsmt_session` cookie; if missing returns `401` + writes `auth.unauthenticated`. Otherwise hashes token with SHA-256, joins `sessions` + `users` (`expiresAt > now` and `isActive = true`), and sets `req.user` with the **live** DB role.
2. **`assertAllRoutesProtected(app)` (`apps/api/src/middleware/auth.ts`):** Walks Express's `_router.stack` recursively at startup; throws an Error if any route has neither `requirePermission(...)` nor `publicRoute()`.
3. **`canApprove(user, quote)` (`packages/core/src/rbac.ts`):** Returns `false` if `!hasPermission(user.role, "quote:approve")` OR `user.id === quote.createdByUserId`.

---

## 4. One Real Trace (`T2.4`: Role Change Takes Effect Immediately)
1. `sales@rsmt.example` logs in → `POST /auth/login` sets `HttpOnly` cookie `rsmt_session=<raw>`.
2. `SALES` calls `GET /admin/audit-events` → `authenticate` sees `role: "SALES"` → `requirePermission("audit:read")` returns **`403`** and logs `auth.forbidden`.
3. `admin@rsmt.example` calls `PATCH /admin/users/<salesId>/role` with `{"role":"MANAGER"}` → updates `users.role` and logs `user.role_changed`.
4. `sales@rsmt.example` (using the **same** cookie, no re-login!) calls `GET /admin/audit-events` → `authenticate` joins `sessions` + `users`, reads `role: "MANAGER"` → **`200 OK`**!

---

## 5. Failure Table

| What can go wrong | What the system does | Where you see it |
| :--- | :--- | :--- |
| Developer adds `app.get("/test", handler)` without `requirePermission(...)`. | `assertAllRoutesProtected` throws and refuses to start the API. | Startup terminal crash (`T2.5`). |
| Unauthenticated `curl` hits protected route without cookie. | Logs `auth.unauthenticated` and returns `401`. | `audit_events` + HTTP `401` (`T2.3`). |
| `SALES` user calls `ADMIN` route with valid cookie. | Logs `auth.forbidden` and returns `403`. | `audit_events` + HTTP `403` (`T2.2`). |
| Attacker brute-forces `POST /auth/login`. | Always returns `"Invalid email or password"` (`401`); after 5 tries returns `429`. | HTTP `429` + `audit_events` (`T2.6`). |

---

## 6. My Test Sheet (Ready for You to Test)

First, make sure `.env` has the `SESSION_TTL_HOURS` and `DEMO_*_PASSWORD` lines from `.env.example`, then run migration + user seed + start API:
```bash
pnpm db:migrate
pnpm db:seed:users
pnpm dev:api
```

In a **second terminal**:

- **T2.1 (Log in as each role + verify `HttpOnly` cookie):**
  ```bash
  curl -i -c /tmp/sales.cookies -X POST http://localhost:3001/auth/login \
    -H "Content-Type: application/json" \
    -d '{"email":"sales@rsmt.example","password":"ChangeMeSales123!"}'
  ```
  - **Expected:** `200 OK` with `"role":"SALES"`, and `Set-Cookie: rsmt_session=...; HttpOnly; SameSite=Lax`. (Repeat for `engineer@rsmt.example`, `manager@rsmt.example`, `admin@rsmt.example` using their `.env` passwords.)

- **T2.2 (As `SALES`, call `ADMIN`/`MANAGER` endpoint → `403` + `audit_events` row):**
  ```bash
  curl -i -b /tmp/sales.cookies http://localhost:3001/admin/audit-events
  ```
  - **Expected:** `HTTP/1.1 403 Forbidden`, and `SELECT action, actor_role FROM audit_events ORDER BY created_at DESC LIMIT 3;` shows `auth.forbidden` for `SALES`.

- **T2.3 (Same endpoint with NO cookie → `401`, not `403`):**
  ```bash
  curl -i http://localhost:3001/admin/audit-events
  ```
  - **Expected:** `HTTP/1.1 401 Unauthorized` (`{"error":"Authentication required"}`).

- **T2.4 (Change user's role while logged in → next request uses new role):**
  ```bash
  # 1. Log in as ADMIN
  curl -s -c /tmp/admin.cookies -X POST http://localhost:3001/auth/login \
    -H "Content-Type: application/json" \
    -d '{"email":"admin@rsmt.example","password":"ChangeMeAdmin123!"}' > /dev/null

  # 2. Get SALES user id from /auth/me
  SALES_ID=$(curl -s -b /tmp/sales.cookies http://localhost:3001/auth/me | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(d.user.id)")

  # 3. Promote SALES -> MANAGER
  curl -i -b /tmp/admin.cookies -X PATCH "http://localhost:3001/admin/users/${SALES_ID}/role" \
    -H "Content-Type: application/json" -d '{"role":"MANAGER"}'

  # 4. Using the SAME /tmp/sales.cookies (no re-login!), call /admin/audit-events
  curl -i -b /tmp/sales.cookies http://localhost:3001/admin/audit-events

  # 5. Restore SALES role back
  curl -s -b /tmp/admin.cookies -X PATCH "http://localhost:3001/admin/users/${SALES_ID}/role" \
    -H "Content-Type: application/json" -d '{"role":"SALES"}' > /dev/null
  ```
  - **Expected:** Step 4 returns `200 OK` immediately without logging in again!

- **T2.5 (Unprotected route refuses to start):**
  Temporarily add `app.get("/test-open", (_req, res) => res.json({ ok: true }));` in `apps/api/src/index.ts` right above `assertAllRoutesProtected(app)` → run `pnpm dev:api` → verify it crashes with `[SECURITY] Unprotected routes detected at startup... GET /test-open` → remove the test line.

- **T2.6 (10 wrong passwords → rate limited + identical error text):**
  ```bash
  for i in {1..10}; do
    echo "--- Attempt $i ---"
    curl -s -w "\nHTTP %{http_code}\n" -X POST http://localhost:3001/auth/login \
      -H "Content-Type: application/json" \
      -d '{"email":"sales@rsmt.example","password":"WrongPassword!"}'
  done
  ```
  - **Expected:** Attempts 1–5 return `HTTP 401` `{"error":"Invalid email or password"}`; attempts 6–10 return `HTTP 429` `{"error":"Too many login attempts. Please try again later."}`. Test an unknown email (`nobody@rsmt.example`) too—verify identical `"Invalid email or password"` text.

---

## 7. Five Interview Questions (With Strong Answers)

1. **Why use server-side sessions in an `HttpOnly` cookie instead of stateless JWTs?**
   *Answer:* Server sessions allow instant logout and instant role revocation/changes (`T2.4`), and `HttpOnly` prevents XSS JavaScript from reading the token. We also store only the SHA-256 `tokenHash` in PostgreSQL so a DB read leak cannot hijack live sessions.
2. **What is the difference between `401 Unauthorized` and `403 Forbidden`?**
   *Answer:* `401` means unauthenticated (missing/invalid/expired cookie — *"who are you?"*). `403` means authenticated, but your role lacks the required permission (*"I know you're `SALES`, you can't access `ADMIN`"*).
3. **Why check permissions (`quote:approve`) instead of roles (`isManager`) on routes?**
   *Answer:* With one `ROLE_PERMISSIONS` map, adding a 5th role (e.g., `AUDITOR`) only adds one entry in `packages/shared/src/rbac.ts` without touching route files.
4. **Why is `canApprove(user, quote)` in `packages/core` instead of just `requirePermission("quote:approve")`?**
   *Answer:* Role permissions cannot express record-level ownership (`quote.createdByUserId !== user.id`). Keeping `canApprove` in `packages/core` enforces segregation of duties regardless of who calls it.
5. **Why does `assertAllRoutesProtected(app)` run at startup?**
   *Answer:* Default-deny fail-safe: if a developer adds a new Express route and forgets `requirePermission(...)`, the server refuses to boot instead of silently exposing an unprotected endpoint.

---

## 8. Honest Limits
- Sessions are stored in PostgreSQL without a Redis cache yet (fine at this scale; trivial to cache later).
- No password-reset email flow or MFA yet (internal B2B team accounts only).
- `canApprove(user, quote)` exists and is built in `packages/core`, and will be wired into quote endpoints in Phase 5 when `quotes` table exists.

---

## 9. Suggested Git Commit & PR
- **Branch:** `feat/phase-2-auth-rbac`
- **Commit (Slice D):** `docs(phase-2): update glossary and add Phase 2 report with T2.1-T2.6 test sheet`
- **PR:** Merge `feat/phase-2-auth-rbac` → `main` (`Closes #<slice-issues>`) after `T2.1`–`T2.6` pass.

---

## 10. Obsidian Interview Card
- **Elevator Pitch:** In Phase 2, we built fail-closed RBAC before any business endpoint: Argon2id passwords, SHA-256-hashed PostgreSQL sessions in `HttpOnly` cookies, one central permission matrix, `canApprove` segregation of duties, login rate limiting, and a startup guard that refuses to boot if any route is unprotected.
- **Trade-off 1 (PostgreSQL Sessions vs JWT):** Chose DB sessions in `HttpOnly` cookies so logout and role changes take effect on the very next request, accepting one indexed SQL join per request.
- **Trade-off 2 (Permission Map + Record Rule vs Role Checks):** Chose `requirePermission(...)` + `canApprove(user, quote)` so a 5th role is a 1-file change and creators can never approve their own quotes.
- **Bug / Failure Mode Debugged:** *(To fill in after running T2.1–T2.6 — e.g., verifying `T2.5` catches an unprotected route at boot and `T2.3` returns `401` rather than `403` when no cookie is sent.)*
