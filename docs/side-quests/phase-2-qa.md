---
tags: [rsmt-project, phase-2, side-quests]
status: active
---

# Phase 2 Side-Quest Q&A

### Q: Why use server sessions in an `HttpOnly` cookie instead of JWT (even with a JWT revoke list)?
- **Answer:** Checking a JWT revoke list on every request removes JWT's only advantage (being stateless) while keeping larger tokens and stale role claims. Server sessions in PostgreSQL give instant 0-second logout and role updates (`T2.4`), whereas big microservice systems accept a 5–15 minute delay with short-lived JWTs + refresh tokens.
- **Analogy:** A 7-day festival wristband (JWT) vs a hotel keycard checked at the front desk computer (`sessions` table) that can be deactivated instantly.
- **Links:** [[phase-2]], [[HttpOnly Cookie]], [[Server Sessions]]

### Q: Why use Argon2id for password hashing instead of `SHA-256` or `bcrypt`?
- **Answer:** `SHA-256` is built to be ultra-fast (great for anonymizing IPs, terrible for passwords because GPUs crack billions per second). `bcrypt` is slow and salted, but uses ~4 KB RAM and silently ignores passwords past 72 bytes; Argon2id forces tens of MB of RAM per guess, crushing GPU cracking.
- **Analogy:** `SHA-256` is a speed-bump; `bcrypt` is a locked door; `Argon2id` is a heavy vault door that requires a forklift (lots of RAM) for every single guess.
- **Links:** [[phase-2]], [[Argon2id]]

### Q: How do we segregate role permissions in code, and what are the other ways (DB-driven RBAC, ABAC)?
- **Answer:** One central map assigns permissions to each role (`SALES`, `ENGINEER`, `MANAGER`, `ADMIN`), and every route uses `requirePermission("...")`. Alternatives include hardcoded role `if` checks (messy), DB-driven RBAC tables for UI-editable roles (overkill here), and ABAC (rules using record attributes like amount or department).
- **Analogy:** A club guest-list where each wristband color maps to a list of rooms (`kitchen`, `vault`, `stage`) on one master board at the door.
- **Links:** [[phase-2]], [[RBAC]]

### Q: How does `canApprove(user, quote)` help if a manager could just ask a salesperson to draft a quote?
- **Answer:** No software can stop two people from colluding offline, but `canApprove` stops one rogue user (or one hacked `MANAGER` account) from creating and approving a quote alone. It also leaves an undeniable audit trail linking both `created_by_user_id` and the approving manager in `audit_events`.
- **Analogy:** A bank manager can approve loans, but cannot sign their own loan paper—forcing at least two separate employees' signatures on every deal.
- **Links:** [[phase-2]], [[Segregation of Duties]]

### Q: Why apply rate limiting if we want customers to send us lots of RFQs?
- **Answer:** We are **not** rate-limiting RFQ uploads—only `POST /auth/login` (employee login) is rate-limited (`T2.6`). A real employee logs in once, while only password-guessing bots hammer `/auth/login` 10+ times with wrong credentials (and we return the same error text so attackers can't probe valid emails).
- **Analogy:** Locking an ATM after 5 wrong PINs without ever closing the bank's main entrance for customers.
- **Links:** [[phase-2]], [[Rate Limiting]]


### Q: Why do we put demo passwords in `.env` instead of code, and where are real passwords stored?
- **Answer:** `.env` stays private on your laptop (never committed to Git), while `.env.example` only holds fake placeholders. When you run `pnpm db:seed:users`, `seed-users.ts` reads those `.env` passwords, scrambles them with Argon2id, and stores only the one-way hash in PostgreSQL's `users.password_hash` column.
- **Analogy:** Writing a secret PIN on a private sticky note at home (`.env`), then storing only its scrambled lock-pattern inside the office safe (`users` table).
- **Links:** [[phase-2]], [[Argon2id]]


### Q: Why store `sessions.tokenHash` (SHA-256) in PostgreSQL instead of the raw session cookie?
- **Answer:** The browser holds the raw random session token in an `HttpOnly` cookie, while PostgreSQL stores only its one-way SHA-256 fingerprint (`tokenHash`). If an attacker ever steals a database backup, they still cannot hijack active logged-in sessions.
- **Analogy:** A gym guard keeps a wax impression of your key in the front-desk logbook instead of a spare key—stealing the logbook doesn't let anyone open your locker.
- **Links:** [[phase-2]], [[Server Sessions]], [[HttpOnly Cookie]]

### Q: How does Node.js run C++ (`argon2`), and why keep it out of `packages/shared`?
- **Answer:** Node.js itself is built on C++ (V8 + libuv) and supports Native Addons, so `argon2` runs heavy 64 MB memory-hard hashing in C++ without blocking JS. Because `apps/web` (React/Vite in the browser) imports `packages/shared` and browsers cannot run C++, keeping `argon2` in backend-only `packages/db` avoids breaking the frontend build.
- **Analogy:** Speaking English (JS) at the front desk while handing heavy safe-cracking to a hydraulic press in the back room (C++), and never trying to ship that hydraulic press inside a customer's browser.
- **Links:** [[phase-2]], [[Argon2id]], [[Monorepo]]


### Q: Why export helpers from `packages/db/src/index.ts` (barrel file) instead of importing internal files directly?
- **Answer:** `packages/db/src/index.ts` acts as the package's public front door (`import { verifyPassword } from "@rsmt/db"`). Other apps like `apps/api` don't need to know internal file paths (`src/password.ts`), so we can reorganize internal files later without breaking imports.
- **Analogy:** A shop's front counter—customers ask the counter for what they need instead of walking into the back storeroom.
- **Links:** [[phase-2]], [[Monorepo]]

### Q: What does `onDelete: "cascade"` on `sessions.userId` do in PostgreSQL?
- **Answer:** It tells PostgreSQL that if a row in `users` is deleted, automatically delete every matching row in `sessions` for that user. Without it, either PostgreSQL refuses to delete the user or orphaned sessions remain behind.
- **Analogy:** Closing a hotel guest's account automatically deactivates all room keycards tied to that guest.
- **Links:** [[phase-2]], [[Server Sessions]], [[Drizzle ORM]]

### Q: What do permission strings like `rfq:upload` or `quote:approve` represent, and how does the backend process them?
- **Answer:** They are not URLs—they are `thing:action` permission locks attached to Express routes via `requirePermission("quote:approve")`. When a request hits the route, `authenticate` loads `req.user` from the session cookie, and `requirePermission` checks `ROLE_PERMISSIONS[req.user.role].includes("quote:approve")`, returning `403` and logging an audit event if missing.
- **Analogy:** The URL is the room door, and `"quote:approve"` is the lock on it—the security guard (`requirePermission`) checks if your role's wristband list includes that sticker before letting you enter.
- **Links:** [[phase-2]], [[RBAC]]

### Q: What is `packages/core`, and why does it have zero database or Express imports?
- **Answer:** `packages/core` is the pure business-rule and math library (approval rules like `canApprove`, GST/paise math, unit conversion, and spec conflict checks) with zero PostgreSQL, Redis, or Express dependencies. Both `apps/api` and `apps/worker` share it, and every rule can be unit-tested in milliseconds with plain JS objects.
- **Analogy:** A pocket calculator whose math (`100 + 18% = 118`) works identically whether you're at a web counter, a background desk, or a test bench—without needing a filing cabinet or phone line.
- **Links:** [[phase-2]], [[Monorepo]], [[Segregation of Duties]]


### Q: How does `authenticate(db)` pass the user's role to routes without trusting the browser?
- **Answer:** On each request, `authenticate(db)` reads the `rsmt_session` cookie, hashes it with SHA-256, and joins `sessions` + `users` in PostgreSQL to get `{ id, email, name, role }`. It attaches that object to in-memory `req.user`, which `requirePermission(...)` checks right before the route runs.
- **Analogy:** A security desk scanning your random hotel keycard, looking up your current access level on their screen, and handing a temporary pass (`req.user`) to the room guard.
- **Links:** [[phase-2]], [[Server Sessions]], [[RBAC]]

### Q: Why does `assertAllRoutesProtected(app)` crash the server at startup instead of doing nothing for untagged routes?
- **Answer:** If a developer adds a new route and forgets `requirePermission(...)`, doing nothing would silently leave that endpoint open to the public internet. Throwing an error at boot turns a silent production data leak into an immediate 1-second catch on your laptop (`T2.5`).
- **Analogy:** A car refusing to shift out of Park when a door is ajar—annoying for two seconds in your driveway, but it stops you from driving onto the highway with the door open.
- **Links:** [[phase-2]], [[RBAC]]

### Q: How does `loginLimiter` track IP addresses, time windows, and login attempts in code?
- **Answer:** `express-rate-limit` reads `req.ip` from the incoming TCP connection and keeps an in-memory map `{ ip -> { count, resetTime } }`. Each `POST /auth/login` increments `count` (resetting after `windowMs = 5 min`); once `count > 5`, it immediately returns `429 Too Many Requests` before checking the DB.
- **Analogy:** A bouncer with a clipboard tallying tries per visitor—after 5 failed knocks in 5 minutes, they stop opening the door until the timer resets.
- **Links:** [[phase-2]], [[Rate Limiting]]

### Q: What is the difference between Pino technical logs and `audit_events` database logs?
- **Answer:** `packages/shared/src/logger.ts` is the single root for technical JSON logs printed to stdout (HTTP requests, startup, DB/Redis health). `apps/api/src/services/audit.ts` writes permanent compliance records (`login_failed`, `auth.forbidden`, `role_changed`) into PostgreSQL's `audit_events` table.
- **Analogy:** Pino logs are the store's CCTV/maintenance tape for engineers, while `audit_events` is the signed legal register showing who unlocked the safe and when.
- **Links:** [[phase-2]], [[Audit Trail]]
