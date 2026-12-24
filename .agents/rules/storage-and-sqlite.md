---
trigger: glob
globs:
  - "src/db/**"
  - "src/server/db*"
  - "src/server/shutdown*"
  - "src/server/exit-plugin*"
  - "src/server/request-guard*"
  - "src/start.ts"
  - "src/server/profiles/**"
  - "src/server/snapshots/**"
---

# Storage, SQLite & Server Security Rules

1. **One SQLite driver on live DBs:** Use `@libsql/client` exclusively for all live profile databases, migrations, and `VACUUM INTO` snapshots. Never open a live DB inode with `node:sqlite` or `better-sqlite3`.
2. **Mandatory connection PRAGMAs:** Every opened live `@libsql/client` connection must run `configureConnection(client)` setting `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = NORMAL`, `PRAGMA foreign_keys = ON`, and `PRAGMA busy_timeout = 5000`.
3. **Additive forward-only migrations only:** Never edit or delete existing files in `src/db/migrations/`. Always separate SQL statements with `--> statement-breakpoint` and rehearse migrations on a `VACUUM INTO` copy before applying.
4. **Never drop `review_logs` triggers:** All four triggers (`review_logs_no_delete`, `review_logs_no_update`, `review_logs_no_update_epoch`, and `review_logs_no_reinsert`) must remain intact across migrations and Memory-Only Resets. Never hardcode `vire.db`; always resolve the active profile database (`vire.db` or `profiles/<id>/gen-NNNN.db`).
5. **No raw file copies of live WAL databases:** Always create backups/snapshots via `VACUUM INTO` into a non-existent `.tmp` path on the same filesystem, verify `integrity_check`, `foreign_key_check`, and FTS5 `integrity-check`, compute SHA-256, mark `0o444`, and rename atomically.
6. **No dynamic `sql.raw()` interpolation:** Use Drizzle parameterized queries or `sql.identifier(...)` instead of string interpolation.
7. **Graceful shutdown:** Drain in-flight DB work, execute `PRAGMA wal_checkpoint(TRUNCATE)`, close the active `@libsql/client`, and remove `.scratch/` directories on `SIGINT`, `SIGTERM`, and Nitro `close`.
8. **Security gate:** Preserve `requestGuard`, `createCsrfMiddleware`, and `passGate` (REQ-028) in `src/start.ts`, plus nonce CSP on all routes including `/_serverFn/*`.
