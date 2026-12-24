# Vire: Agent Engineering Guide

Vire is a local-first, keyboard-first spaced-repetition study application for Finnish (strong through B1, introductory B2-C1; standard kirjakieli and spoken puhekieli) and precise English (C1-C2). It runs locally on Node with TanStack Start, Nitro 3, Drizzle ORM, `@libsql/client`, `ts-fsrs` (FSRS-7), `@yongsk0066/voikko`, AI SDK 7, and Tailwind CSS v4.

`CLAUDE.md` and `.claude/` are the current rules for Claude Code, which works on this repository too. Keep both sets, and keep them saying the same. For Antigravity sessions, modular domain rules live in `.agents/rules/*.md` and repeatable verification workflows live in `.agents/skills/*/SKILL.md`.

## Authoritative Project Docs

- Current programme brief: `docs/PHASE_7_BRIEF.md`
- Requirements: `specs/requirements.md`
- Architecture & decision records: `specs/architecture.md`
- Design system: `DESIGN.md`
- Content authoring rules: `docs/content-guide.md` (edit `curriculum/`, never generated JSON in `src/content/` directly)
- Third-party licensing: `THIRD_PARTY_LICENSES.md`

## Core Commands

- Run heavy checks strictly one at a time on this 8 GB MacBook Air M1 (do not run `pnpm check` or multiple heavy suites concurrently, and never run `pnpm build` while a dev or preview server is serving from `.output/`):
  - `pnpm typecheck`, `pnpm lint`, `pnpm audit:ui`, `pnpm content:check`
  - `pnpm build` then `pnpm test:build` and `pnpm test:unit`
  - `pnpm test:e2e`: Playwright end-to-end and `@axe-core/playwright` WCAG 2.2 AA suite.
- `pnpm content:compose` and `pnpm content:check`: regenerate `src/content/` from `curriculum/` and validate written Finnish with Voikko and English headword uniqueness.

## Non-Negotiable Invariants

1. **Append-only review history:** `review_logs` rows are never deleted or overwritten; undo marks `rolled_back_at`, and Memory-Only Reset increments `study_epochs` without dropping triggers.
2. **One SQLite driver on live databases:** Every live database read, write, migration, and `VACUUM INTO` snapshot uses `@libsql/client` exclusively. Never open live or profile DB files with `node:sqlite` or `better-sqlite3`, and never copy an open WAL database with `fs.copyFile`.
3. **S90 memory threshold:** Always measure memory strength using `scheduler.s90(state)` (`model.nextInterval(state, 0.9)`), never raw FSRS-7 `stability`.
4. **Voikko server-only boundary:** `@yongsk0066/voikko` (`voikko-fi`, GPL-2.0+) must never enter client bundles.
5. **Loopback and remote auth:** Bind `127.0.0.1` by default. Preserve the REQ-028 `pnpm phone` access gate in `src/start.ts`.
6. **Nordic editorial UI craft:** Only semantic OKLCH tokens from `src/styles/tokens.css`, integer 4px spacing, hairline row layout, `>= 28x28px` desktop / `>= 44x44px` mobile pointer targets, 0ms review hotkeys, no streaks/praise, and zero em dashes (`U+2014`).
7. **Live repo wins for user intent:** Preserve all existing working routes (`/finnish`, `/words`, `/decks`, `/memory`, `/leeches`, `/capture`, `/settings`), all 18 packs, and `Back.tsx` navigation.
