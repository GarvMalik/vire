# Vire tasks

Status: approved at Gate 1 on 2026-12-23. Phase 2 (T2.1 to T2.9) is done, and the user passed its checkpoint on 2026-12-23. Phase 3 is done; the user started Phase 4 after it. Phase 4 (T4.1 to T4.11) is done, and the user approved it on 2026-12-23. Phase 5 started on 2026-12-23.

**Where Phase 3 stands (2026-12-23).**

- Done and verified together in a build: T3.1, T3.2, T3.6, T3.7, T3.8, T3.10, T3.11. Not verified: real model suggestions, fetching a real page through the app, how the voices sound, the browser voice, and a screen reader.
- All seven chapters and 40 words were read twice by a second AI reader (`docs/content-review.md` is the first report). Every point is corrected or was judged and kept. No Finnish speaker has read them.
- **The checkpoint is passed.** The user read the sample and answered "Write the rest" on 2026-12-23. The two points put to them there are taken as agreed: spoken example lines keep the full case endings (*talossa*, not *talos*), and new cards come only from started chapters.
- **T3.3 to T3.5 are done** (2026-12-23). All 70 chapters and nine packs are written, read by a second AI reader and corrected: 1,680 items, 2,535 cards. `docs/content-review.md` has the counts and what is left for a Finnish speaker; six items stay marked as doubtful. The course is written in `curriculum/` and composed into `src/content` (format in `docs/content-guide.md`).
- With the full course loaded, in a build in a scratch copy: starts in 0.2 s, pages in about 0.1 s, search under 0.1 s; 31 end-to-end and 642 unit tests pass. The speed test (REQ-023) now runs after the other tests, because beside them it measured the load of the machine.
- **T3.9 is done** (2026-12-23). The audit found no blocker, 3 major and 11 minor defects. All are fixed but one, A-04, which is left as it is: axe reports whatever control lies half under the bottom bar, and scrolling clears it. The orchestrator tested the fixes; the auditor has not. Phase 5 audits everything again.
- **To see it,** the user runs `pnpm build` and then `pnpm demo`. The build in `.output` is still the one from Phase 2.
- The content check and the answer check have separate rules for speech on purpose. The first asks whether a word can come from the sentence beside it, in any order; the second decides whether an answer is right, so it is strict about order and person.

Carried over from the audit (`docs/qa-report.md`), both small: a server that hangs is never counted as a failed save (rest of QA-32), and a killed restore can leave a tiny `.restore-state.json.tmp` (rest of QA-30).

Each task names one owner, and owners never share files. "Done" means the listed checks were run and passed, and the orchestrator ran them again. Tasks on the same line of a phase's order run at the same time.

Owners: **orch** orchestrator, **srs** srs-engine-engineer, **ai** ai-capture-engineer, **ui** ui-craft-engineer, **ling** finnish-linguist-architect, **qa** qa-visual-accessibility-auditor, **sec** security-code-reviewer.

## Phase 2: engine and shell, one working slice

Order: T2.1 → (T2.2, T2.3, T2.5, T2.7) → T2.4 → T2.9 → T2.6 → T2.8. T2.6 can begin on the shared types with sample data while T2.4 and T2.9 are built.

| Id | Owner | Task | REQ | Done when |
|---|---|---|---|---|
| T2.1 | orch | Scaffold: `git init` (the `.gitignore` is already there), separate development data folder, pnpm, Node 24 pinned for the project, TanStack Start, TypeScript, ESLint, Vitest, Playwright, exact versions, and the shared types and Zod schemas in `src/lib/shared`. Smoke-test the two risky modules (Voikko WASM, native optimiser) inside a production build | 019 | Typecheck, lint and an empty unit suite pass; both modules load in the built server. `pnpm check` gains the UI audit in T2.7 and the content check in T3.2 |
| T2.2 | ai | Server base: loopback binding, `Host` and `Origin` check, error shape, validation wrapper | 019 | Foreign `Host`, `Origin` and other local ports are refused, on functions and routes; the security policy header holds in the production build |
| T2.3 | srs | Schema, migrations, append-only triggers, repositories, backup and restore commands | 001, 002, 020 | Migrating empty and filled databases works; backup with writes still in the WAL and restore over a leftover WAL both pass; triggers are checked after a table rebuild |
| T2.4 | srs | Scheduler wrapper, `S90`, queue builder, siblings, leech rule, daily limits | 001, 002, 004, 008, 024 | Property tests for round-trip and undo; queue benchmark at 10,000 cards |
| T2.5 | ui | `tokens.css`, fonts, theme without flash, rail and bottom bar, focus style | 025 | Computed fonts and tokens match `DESIGN.md`; contrast test passes for every pair in use |
| T2.6 | ui | Review view with modes 1 and 2, grade row, undo, shortcut handling, `?` sheet, Today | 006, 017, 018 | A full session runs from the keyboard with 12 fixture cards |
| T2.9 | ai | Study server functions: today, start and resume a session, grade, undo, edit a card | 001, 002, 019 | A grade sent twice counts once; a stale card is refused |
| T2.7 | orch | `audit:ui` with rules S01 to S13, each with a passing and a failing fixture | | Every rule catches its failing fixture |
| T2.8 | qa | Audit the slice: e2e, axe, keys, screenshots | all above | No P0 or P1 open |

**Checkpoint.** You get a running app with a dozen cards, to try before content is built on top of it.

## Phase 3: content, capture, audio

Order: T3.1 → (T3.2, T3.6, T3.7) → T3.10 → (T3.3, T3.4, T3.5, T3.11) → T3.8 → T3.9. **qa** writes the e2e journeys from the requirements while the interface is being built.

| Id | Owner | Task | REQ | Done when |
|---|---|---|---|---|
| T3.1 | ai | Finnish analyser over Voikko: lemma, features, compounds, `checkAnswer` with accept and reject lists, spoken rules | 010 | Trap list passes: `ovea`/`ovia`, `tapaan`/`tavaan`, `mettä`, `toi`, `ä`/`a` |
| T3.2 | ling | Content schemas, `content:check`, and **one chapter per domain (7) plus 40 words** as a sample | 022 | All forms pass, and you have read the sample |
| T3.3 | ling | Remaining grammar chapters (see manifest) | 005, 022 | `content:check` passes; second reader's findings are closed |
| T3.4 | ling | Vocabulary packs (see manifest) | 022 | As above |
| T3.5 | ling | English starter set | 022 | Schema passes; second reader's findings are closed |
| T3.6 | ai | Capture: recognise, find duplicates, enrich, check, accept; link import; manual entry | 009, 016, 021 | Mock-model tests, hostile text fixtures and private-address tests pass |
| T3.7 | ai | Speech: provider router, content-addressed cache, local voice, browser voice | 011 | Same text gives a cache hit; nothing outside the cache folder can be read; text starting with `-o` and text with `<` and `&` are spoken, not obeyed |
| T3.10 | srs | Content sync: loads `src/content` into the database by `content_key` and `content_hash`, can be repeated, and never overwrites an edited item | 012, 026 | Running it twice changes nothing; an edited item is kept and the new version stored beside it |
| T3.11 | ai | Server functions for chapters, words, search, capture, settings, doubtful items | 009, 012, 015, 022 | Inputs validated; each has a test |
| T3.8 | ui | Grammar index and chapter, decision tree, capture panel, word list, search, settings, card editing, marking and listing doubtful items, choosing between an edited and an updated item | 009, 011, 012, 015, 022 | Works with the network blocked and with no keys |
| T3.9 | qa | Audit | | No P0 or P1 open |

**Checkpoint after T3.2.** You read the sample chapters before the other 60 or so are written in the same style. This is the cheapest place to correct tone, depth and mistakes.

## Phase 4: adaptive testing and memory

Built 2026-12-23, audited, and all 14 findings fixed. Open: an import into Anki desktop (T4.8), a screen reader, sound and a real phone have not been tried. Order: (T4.1, T4.5, T4.6, T4.8, T4.10, T4.11) → (T4.2, T4.3, T4.4, T4.7) → T4.9. **qa** writes journeys (b) to (e) meanwhile, so the interface tasks have them to pass.

| Id | Owner | Task | REQ | Done when |
|---|---|---|---|---|
| T4.1 | srs | Blocked and contrast sessions, confusion sets, remediation states | 005, 007 | Simulated learner moves from blocked to mixed at the defined point |
| T4.2 | ui | Modes 3 to 6 | 006, 011 | Each mode completes from the keyboard |
| T4.3 | ui | Remediation drawer with comparison | 007 | E2e path (c), first half |
| T4.4 | ui | Leech wizard | 008 | E2e path (c), second half, with no AI key |
| T4.5 | srs | Load simulation, calibration and `S90` statistics | 003 | Simulation finishes in under a second for 10,000 cards |
| T4.6 | srs | Optimiser in a worker, held-out comparison, replay of history, restore of old weights | 013 | A worse fit is not recommended; replay is atomic; undo, replay, undo gives the right state |
| T4.7 | ui | Memory view with four figures, own chapters and decks, optimiser, export, import and restore screens | 003, 012, 013, 014, 020 | Chart text summaries match the data; e2e path (d) |
| T4.8 | srs | Export and import: JSON, Markdown, CSV, Anki text | 014, 020 | JSON round trip is identical; a file imports into Anki desktop |
| T4.10 | ai | Server functions for contrast sessions, remediation, leech actions, statistics, optimiser, own chapters, export, import, restore | 005, 007, 008, 012 to 014, 020 | Inputs validated; each has a test |
| T4.11 | ling | Register and sentence upgrade cards, which the course lacked | 006, 011 | At least 80 and 60, read by a second reader; no existing card moves |
| T4.9 | qa | Audit | | No P0 or P1 open |

## Phase 5: audit and finish

Known and left as it is, all P3: with doubled text on a phone some drop-downs cut their text and the bottom bar grows tall (QA5-06). Not tried by anyone: a disk that is really full, Safari, a real phone, a screen reader, how the voices sound, AI suggestions with a real key, the instructions for an AI in a real AI chat, and an import into Anki desktop. No Finnish speaker has read the course.

Order: (T5.1, T5.2) → T5.3, repeated until clean → T5.4

| Id | Owner | Task | Done when |
|---|---|---|---|
| T5.1 | qa | All six acceptance gates in full, 24 screenshots (6 views × 2 sizes × 2 themes) looked at one by one, benchmark | Report in `docs/qa-report.md` |
| T5.2 | sec | Security and data-loss review | Report returned |
| T5.3 | owners | Fix, then the same auditor checks again | No P0 or P1 open; every P2 fixed or listed |
| T5.5 | orch | Filters by level, progress and order on Finnish, Words and English (REQ-027), asked for by the user during this phase | Unit and e2e tests; seen at 320, 390 and 1440px; the auditor has checked it |
| T5.6 | orch | Asked for by the user during this phase: two files under Import that help to make one that fits, with level, note and examples (REQ-014), and icons in the bottom bar and on a few buttons | Unit and e2e tests; the auditor has checked it |
| T5.7 | orch | Use from a phone, asked for by the user on 2026-12-24: sign-in, sessions, one outside address, the command `pnpm phone`, icons and manifest (REQ-028, D8, D17) | Unit and e2e tests; security review and auditor have checked it |
| T5.8 | orch | Asked for by the user on 2026-12-24: the English section becomes Decks, Words lists Finnish only, and six English packs are added: idioms, C1 phrases, British, American and Gen Z slang, rare finds (REQ-025, REQ-026) | Content check; second reader's findings are closed; old addresses lead on; e2e tests |
| T5.9 | orch | Asked for by the user on 2026-12-24: a visible way back on every page outside the main navigation, and from an open pack (REQ-025, DESIGN 3) | e2e tests; seen at 390px |
| T5.4 | orch | README with setup, backup and keys; final requirement-by-requirement check | Every REQ has a passing test or is listed as not met |

## Content manifest

The brief gives topics but no amounts. These are proposed.

| Domain | Chapters | Domain | Chapters |
|---|---|---|---|
| 1 Sounds and length | 6 | 5 Rections | 6 |
| 2 Verbs | 16 | 6 Sentence types and constructions | 12 |
| 3 Nouns, cases, wordtypes | 16 | 7 Spoken Finnish and region | 10 |
| 4 The object | 4 | **Total** | **70, each with 6 to 10 notes** |

| Vocabulary pack | Items |
|---|---|
| Core, A1 to A2 | 400 |
| Seven everyday-life packs, A2 to B2, 60 each | 420 |
| Spoken Finnish and discourse words | 120 |
| English C1 to C2 | 120 |
| English added on 2026-12-24: idioms 8, C1 phrases 6, British, American and Gen Z slang and rare finds, 12 each | 62 |
| **Total** | **1,122** |

How quality is held:

1. The analyser checks every written form: lemma and features, not only that the word exists.
2. A second agent that did not write the text reads every sentence for naturalness, register and claims about grammar. It sees the finished text only.
3. Whatever either is unsure of is marked `needs-review` and shown as such in the app.
4. You can mark anything doubtful while studying.

What this does not give you is a native speaker's judgement. If someone can read a sample of about 100 sentences, that would tell us more than any further automated check.
