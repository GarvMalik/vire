# Vire

A personal, keyboard-first study app for one person: C1–C2 English precision, and Finnish in both standard (kirjakieli) and spoken (puhekieli) registers, strong through B1 with an introduction to B2 to C1. It runs on the user's own machine, on local SQLite files.

## Where things are decided

| Question | File |
|---|---|
| What must be true | `specs/requirements.md` (REQ ids) |
| How it is built, and why | `specs/architecture.md` (includes decision records) |
| What v0.3.0 (Phase 6) set out to do | `docs/PHASE_6_IMPLEMENTATION_PLAN.md` (REQ-6xxx ids) |
| What v0.3.0 really did, and what was broken | `docs/CLAUDE_VERIFICATION_REPORT.md` |
| What Phase 7 sets out to do, what was agreed, and the user's 19 choices to keep | `docs/PHASE_7_BRIEF.md` (R7.x.x ids) |
| How it looks, moves and speaks | `DESIGN.md` |
| Which library API is real | `docs/research-notes.md` |
| How content is written | `docs/content-guide.md`. Edit `curriculum/`, never the JSON in `src/content/chapters` or `packs` |
| Who may write where | `.claude/ownership.json` |

If code and spec disagree, stop and fix the spec first, or fix the code. Do not leave them apart. Profiles, snapshots, recovery and study epochs are REQ-030 to REQ-033.

### Two agents work on this repository

`AGENTS.md` and `.agents/` are the rules for Google Antigravity, which built Phase 6. This file and `.claude/` are the rules for Claude Code. Both are current. Both sets state the same invariants. Keep both, and never delete one for the other. If they differ, check the code, tell the user, and correct the one that is wrong. `docs/V0_3_0_RELEASE_AUDIT.md` is a claim by the builder. It said that lint passed when lint failed.

## Current state (checked 2026-12-24)

- Phases 0 to 6.6 are on `main`, with the three Phase 6 data-safety defects (P0) and P1 defects fixed and tested.
- Phases 7.1 to 7.4 are shipped on `main` (pictures, auth ordering, auto daily/pre-migration snapshots, English metadata + FTS5 search, mobile polish, regional accents, reading log, `fi.pack.foundations`, `fi.pack.everyday-dialogues`, 10-chapter active pedagogy pilot with `Build`/`TryIt`/`more`, 91 hardened listening distractors, and 24 sentence-level listening cards). Phase 7.5 Part A (`mixNewPacks` toggle + Tier 1-3 new-card ordering) and Batch 1 (4 English sub-packs, 120 items, 242 cards) are shipped; Phase 7.2 Part F, Phase 7.3 Part E (visual guides), and Phase 7.5 Batch 2+ / Batch 7.5b remain intentionally paused pending human review.
- Phase 8 is active (8.1 stabilization/backfill, 8.2 additive dual-lane scoped practice + bury, 8.3 decluttered sub-tabbed UI + Practice Just This, 8.4 offline Memory diagnostics/leech triage/capture inbox + optional tools).
- The version is stated in `package.json` only (`0.3.0`).
- The course holds 74 chapters, 22 packs (11 Finnish, 11 English), 2,269 items (1,947 Finnish, 322 English), and 3,807 cards (3,149 Finnish, 658 English), 188 of them listening cards. Ten chapters also hold 89 exercises (REQ-035: 30 build, 15 try, 44 more), which are not cards and write nothing.
- All 322 English items populate structured metadata (`region`, `rudeness`, `currency`, `checkedAt`, `tier`) so Decks filters include every English pack.

## Rules that always hold

1. **Reviews are never lost.** A grade and its log are saved in one transaction. `review_logs` is append-only, kept so by four triggers (`_no_delete`, `_no_update`, `_no_update_epoch`, `_no_reinsert`). Undo marks a row as rolled back. Never drop a trigger, and never use `REPLACE`.
2. **One SQLite driver on live databases.** `@libsql/client` only, for reads, writes, migrations and `VACUUM INTO`. `node:sqlite` is allowed for the separate `lock.db` and in tests. Every connection goes through `configureConnection` (WAL, `synchronous=NORMAL`, foreign keys, 5 s busy timeout).
3. **Never copy a live database file,** and never open the real data folder from development or tests.
4. **Databases are swapped by generation, not overwritten.** The default profile starts in `vire.db`. A clean reset or a promotion writes `profiles/<id>/gen-NNNN.db`, then replaces `profiles.json` atomically. Any code that touches "the database" must ask which file is active, never assume `vire.db`. The backup functions take a `Whose` (a `Db` is one). Copies of the default profile are in `backups/`, those of others in `backups/profiles/<id>/`.
5. **A memory-only reset starts a new study epoch.** It adds a `study_epochs` row and resets card state. It never deletes logs. Queue, statistics and the optimiser read the current epoch only. Exactly one epoch is open. An export holds the epochs, and an import maps them (`src/db/import.server.ts`), so never copy an `epoch_id` from another database.
6. **Recovery mode is read-only in three ways:** a scratch copy with `PRAGMA query_only`, a 409 for every server function not on the allow list, and a banner. Promoting always takes a verified `pre-promote` snapshot first.
7. **Migrations only add.** Never edit an existing file in `src/db/migrations/`.
8. **Memory thresholds use `S90`,** the days until predicted recall falls to 90%. In FSRS-7 the raw `stability` field is not that number.
9. **Scheduling code is pure.** The time is passed in. No clock, database or random source inside `src/lib/srs`. FSRS-7 always, with `allowModelOverride: false`. Never call `computeOptimalSteps`. With the default weights the first gap and the growth after it are limited (REQ-6201, REQ-001), in `scheduler.ts` and `simulate.ts` alike. The limits move dates, never memory state. Days and stability are stored as `REAL`.
10. **Everything works without a network or API keys,** except features that are by nature remote. Those say so plainly.
11. **Pasted and fetched text is untrusted.** It goes to a model only as delimited data, with no tools, and nothing is saved until the user accepts it. AI SDK 7: `generateText` with `Output.object()`, never `generateObject` or `streamObject`.
12. **API keys stay on the server.** The app listens on `127.0.0.1` only. Another device comes through a private HTTPS proxy, and then every device signs in (REQ-028). Nothing is answered before the gate in `src/start.ts`.
13. **Voikko is server-only.** It is GPL. None of it may reach the client bundle; `pnpm test:build` checks.
14. **Written Finnish is checked by the analyser** before it ships. That proves a form exists, not that a sentence is natural, so every new item is `needs-review` until `curriculum/reading-log.txt` has a **person** for it. An AI reading corrects, but does not lift it. Never write a `person` line that no person gave.
15. **Puhekieli is a register, not an error.** So are regional forms, which are for recognition only. Spoken audio is made from spelled-out spoken Finnish. English is read in the accent of the item's `region`.
16. **Never use OpenAI `tts-1`, `tts-1-hd` or `gpt-4o-mini-tts`.**
17. **No streaks, points or praise.** Nothing may reward pressing Good.
18. **Only design tokens.** `src/styles/tokens.css` sets every default Tailwind family to `initial`. No arbitrary values, default colours or half steps. Reveal and grade have no animation.

## Commands

| Command | Does |
|---|---|
| `pnpm check` | typecheck, lint, unit tests, UI audit and content check together |
| `pnpm typecheck`, `lint`, `test:unit`, `audit:ui`, `content:check` | each on its own (`test:unit` runs with `--maxWorkers=2`; there is no `pnpm test`) |
| `pnpm build`, then `pnpm test:build` | production build, then the smoke test of it |
| `pnpm test:e2e` | Playwright and axe, WCAG 2.2 AA, light and dark. About 6 minutes |
| `pnpm dev`, `pnpm demo` | development server; built app on development data (port 4311) |
| `pnpm db <command>` | development data |
| `pnpm content:compose` | makes `src/content` from `curriculum/` |
| `pnpm exec tsx scripts/audio-audition.ts` | 30 test clips of the voices, in a temporary folder |
| `pnpm start`, `backups`, `restore <file>`, `phone` | **real data.** Only when the user asks |

- Run `pnpm build` before `pnpm test:unit`: `production-guard.test.ts` tests the server functions of the build it finds.
- `pnpm build` replaces `.output`, which a running `demo` or `start` is serving. Build in a copy when one is running.
- Run the heavy suites one at a time. `tests/audio/say.test.ts` and `tests/e2e/speed.spec.ts` fail when the machine is busy; run them alone before calling it a defect.

## Conventions

- TypeScript strict, with `noUncheckedIndexedAccess`. No `any`, and no non-null `!` outside tests.
- Zod schemas are the source of types at every boundary: server functions, model output, content files, import.
- Server-only modules end in `.server.ts`.
- Dates are stored as UTC milliseconds. The study day starts at 04:00 local time.
- Tests that cover a requirement start with its id: `REQ-004 buries siblings on the same day`.
- Client calls stop after 15 seconds by default (`src/components/call.ts`). What may wait for a model passes `REMOTE_TIMEOUT_MS`, and what goes through the whole database or a file passes `LONG_TIMEOUT_MS`. Add such a request to `tests/ui/time-limits.test.ts`.
- Finnish text carries `lang="fi"`.
- Exact versions in `package.json`, no ranges. New dependencies need a reason in `specs/architecture.md`.

## Working with subagents

- The orchestrator owns this file, `AGENTS.md`, `.claude/`, `docs/`, `src/content` and all configuration. It writes briefs, resolves conflicts and merges. It does not write feature code while work is delegated.
- One agent works at a time, and checks run one after another: together they fail on this 8 GB machine.
- One owner per directory. Two agents never write the same file. A hook blocks Write and Edit outside an agent's scope, but Bash can still write, so check `git status` before accepting work.
- A brief names the task id, the REQ ids, the files and what done looks like.
- A worker's report is a claim. Run the checks yourself before marking a task done.
- `qa-security-auditor` changes nothing and never fixes what it finds.

## Hooks

- Before a Write or Edit: `scope-guard.mjs` enforces ownership.
- After a Write or Edit: `verify.mjs edit` runs typecheck and lint.
- When a building subagent stops: `verify.mjs full` adds the unit tests.

A roster agent hears only about files in its own scope. If a session cannot load the agent types, run them as general agents and register each id in `.claude/agent-roles.local.json`, or the scope guard does not apply to them.
