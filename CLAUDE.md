# Vire

A personal, keyboard-first study app for one person: C1–C2 English precision, and Finnish from A1 to C2 in both standard (kirjakieli) and spoken (puhekieli) registers. It runs on the user's own machine, on a local SQLite file.

## Where things are decided

| Question | File |
|---|---|
| What must be true | `specs/requirements.md` (REQ ids) |
| How it is built, and why | `specs/architecture.md` (includes decision records) |
| What to do next, and who does it | `specs/tasks.md` |
| How it looks, moves and speaks | `DESIGN.md` |
| Which library API is real | `docs/research-notes.md` |
| How Finnish and English content is written | `docs/content-guide.md`. Edit `curriculum/`, never the JSON in `src/content/chapters` or `packs` |
| Who may write where | `.claude/ownership.json` |

If code and spec disagree, stop and fix the spec first, or fix the code. Do not leave them apart.

## Current state

Gate 1 approved 2026-12-23. Phase 2 is done and approved by the user on 2026-12-23. Phase 3 (content, capture, audio): the user read the sample and approved the rest on 2026-12-23, the whole course is written and second-read, and the findings of the closing audit (T3.9) are fixed. Phase 4 (card types, remediation, leeches, statistics, optimiser, export and import) is built, audited and its findings are fixed on 2026-12-23. The user approved it on 2026-12-23. Phase 5 (security review, final audit, handover) started the same day and was closed by the auditor on 2026-12-24, with the sign-in for other devices (REQ-028). The same day, at the user's request, English became Decks with six more packs, and every inner page got a way back (T5.8, T5.9). See `specs/tasks.md`.

## Rules that always hold

1. **Reviews are never lost.** A grade and its log are saved in one transaction. `review_logs` is append-only; undo marks a row as rolled back. Never use `REPLACE` on it, never copy a live database file, and never open the real data folder from development or tests.
2. **Memory thresholds use `S90`,** the days until predicted recall falls to 90% (`model.nextInterval(state, 0.9)`). In FSRS-7 the raw `stability` field is not that number. Never compare it with days.
3. **Scheduling code is pure.** The time is passed in. No clock, database or random source inside `src/lib/srs`.
4. **Everything works without a network or API keys,** except features that are by nature remote. Those say so plainly.
5. **Pasted and fetched text is untrusted.** It goes to a model only as delimited data, with no tools available, and nothing is saved until the user accepts it.
6. **API keys stay on the server.** The app listens on `127.0.0.1` only. Another device reaches it through a private HTTPS proxy on the same machine, and then every device signs in (REQ-028). Nothing is answered before the gate in `src/start.ts`.
7. **Written Finnish is checked by the analyser** before it ships. The analyser proves that a form exists, not that a sentence is natural, so uncertain sentences are marked `needs-review`.
8. **Puhekieli is a register, not an error.** So are regional forms, which are for recognition only.
9. **No streaks, points or praise.** Nothing may reward pressing Good.
10. **Only design tokens.** No arbitrary values, no default Tailwind colours.

## Commands

`pnpm dev`, `pnpm build`, `pnpm demo` (built app on development data), `pnpm start` (built app on the real data), `pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm test:build`, `pnpm test:e2e`, `pnpm audit:ui`, `pnpm db <command>` (development data), `pnpm backups` and `pnpm restore <file>` (real data), `pnpm phone` (access from other devices, real data), `pnpm content:compose` (makes `src/content` from `curriculum/`) and `pnpm content:check`

`pnpm check` runs typecheck, lint, unit tests, the UI audit and the content check at the same time.

## Conventions

- TypeScript strict, with `noUncheckedIndexedAccess`. No `any`, and no non-null `!` outside tests.
- Zod schemas are the source of types at every boundary: server functions, model output, content files, import.
- Server-only modules end in `.server.ts`.
- Dates are stored as UTC milliseconds. The study day starts at 04:00 local time.
- Tests that cover a requirement start with its id: `REQ-004 buries siblings on the same day`.
- Finnish text carries `lang="fi"`.
- Exact versions in `package.json`, no ranges. New dependencies need a reason in `specs/architecture.md`.

## Working with subagents

- The orchestrator owns `specs/`, `DESIGN.md`, this file, `package.json` and all configuration. It writes briefs, resolves conflicts and merges. It does not write feature code while work is delegated.
- One owner per directory. Two agents never write the same file. A hook blocks Write and Edit outside an agent's scope, but Bash can still write, so check `git status` before accepting work.
- A brief names the task id, the REQ ids, the files and what done looks like.
- A worker's report is a claim. Run the checks yourself before marking a task done.
- `qa-visual-accessibility-auditor` and `security-code-reviewer` never fix what they find.

## Hooks

- Before a Write or Edit: `scope-guard.mjs` enforces ownership.
- After a Write or Edit: `verify.mjs edit` runs typecheck and lint.
- When a building subagent stops: `verify.mjs full` adds the unit tests.

A roster agent hears only about files in its own scope. If a session cannot load the agent types, run them as general agents and register each id in `.claude/agent-roles.local.json`, or the scope guard does not apply to them.
