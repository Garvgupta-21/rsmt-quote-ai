---
tags: [rsmt-project, phase-2, side-quests]
status: active
---

# Phase 2 Side-Quest Q&A

### Q: Why does changing a demo password in `.env` not automatically change the login password in the app?
- **Answer:** During login, `apps/api` checks the Argon2id `password_hash` saved inside PostgreSQL (`users`), not `.env`. Only the seed script (`pnpm db:seed:users`) reads `DEMO_*_PASSWORD` from `.env`, and `onConflictDoNothing` skips existing emails.
- **Analogy:** Editing the spare key label on your desk does not re-key the front door lock—you have to update the lock itself (re-seed after clearing or using `onConflictDoUpdate`).
- **Links:** [[phase-2]], [[Argon2id]]

### Q: How does `curl` save and send cookies (`-c` vs `-b`), and why does omitting `-b` return `401`?
- **Answer:** Unlike a browser, `curl` has no memory between commands. `-c /tmp/file` saves the server's `Set-Cookie` header to a file, and `-b /tmp/file` attaches it to a request; omitting `-b` sends zero cookies so the server treats you as unauthenticated (`401`).
- **Analogy:** `-c` puts your visitor badge in your pocket, and `-b` flashes it to the security guard; if you leave it in your pocket, the guard doesn't know you already checked in.
- **Links:** [[phase-2]], [[HttpOnly Cookie]]

### Q: What is the difference between `401 Unauthorized`, `403 Forbidden`, and `HTTP 000` in `curl`?
- **Answer:** `401` means no valid session cookie was sent ("who are you?"). `403` means you are logged in, but your role lacks permission ("I know you're `SALES`, you can't access `ADMIN`"). `HTTP 000` means `curl` couldn't connect at all because the server isn't running.
- **Analogy:** `401` = no ID card at the building gate; `403` = valid employee card, but locked out of the server room; `HTTP 000` = the building itself is closed.
- **Links:** [[phase-2]], [[RBAC & Permission Matrix]]

### Q: What does `EADDRINUSE: address already in use :::3001` mean when starting `apps/api`?
- **Answer:** Another `pnpm dev:api` process is already listening on port `3001`, and only one program can bind to a port at a time. Stop the old process (`Ctrl+C` in its tab or `lsof -ti:3001 | xargs kill -9`) before starting a new one.
- **Analogy:** Two shopkeepers cannot stand behind the exact same numbered counter (`3001`) at the same time—the first one has to step out first.
- **Links:** [[phase-2]], [[phase-1]]
