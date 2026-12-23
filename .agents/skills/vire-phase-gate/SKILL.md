---
name: vire-phase-gate
description: Repeatable verification gate checklist for each Vire v0.3.0 upgrade phase before committing.
---

# Vire Phase Verification Gate

Run all checks below before creating a phase commit on `feat/v0.3.0-upgrade`:

1. **Static, lint, unit, UI audit, and content check:**
   ```bash
   pnpm check
   ```
   Every sub-check (`typecheck`, `lint`, `test:unit`, `audit:ui`, `content:check`) must exit 0.

2. **Production build and smoke/security verification:**
   ```bash
   pnpm build && pnpm test:build
   ```
   Confirms Nitro 3 production build, loopback-only binding, resolved `@tanstack/start-server-core >= 1.169.39`, CSP on `/_serverFn/*`, and zero Voikko/secret leakage into `.output/public/`.

3. **Zero em-dash check:**
   Verify no `U+2014` characters were introduced in modified source, UI, or documentation files.

4. **End-to-end & accessibility gate (when UI, routes, or storage changed):**
   ```bash
   pnpm test:e2e
   ```

5. **Clean atomic commit:**
   Review `git status` and `git diff --stat` to ensure no `.env*`, live `.db`, `-wal`, `-shm`, or `.scratch/` files are staged, then create one atomic commit per phase with a documented rollback command.
