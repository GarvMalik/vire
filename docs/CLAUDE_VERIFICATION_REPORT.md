# Vire v0.3.0: verification report

Checked by Claude on 2026-12-24. Commit `5e9e090` on `feat/v0.3.0-upgrade`, compared with `26a5af0` on `main`. Tests and builds ran in a scratch copy with practice data. The real data folder was not opened. No application file was changed.

> **Update, later on 2026-12-24:** defects 1, 2, 3 and 8 are fixed, each with tests that failed first (`tests/srs/profile-restore.test.ts`, `tests/srs/transfer.test.ts`, `tests/server/transfer.test.ts`). Defects 6 and 7, the 15-second limit and the lint error, were fixed after them (`tests/ui/time-limits.test.ts`, `capture.spec.ts`, `transfer.spec.ts`). Defects 4 and 11, the mixed study periods and the hang on a hostile epoch number, were fixed next (`tests/srs/import-epochs.test.ts`). For defect 5, the early intervals, the user chose from a comparison: with the default weights a gap grows at most 5 times after Good (`tests/srs/scheduler.test.ts`). Defect 10 is fixed too: cards whose question and answer are the item's own text change with it, and the page counts those to check (`tests/shared/follow.test.ts`). The rest of this report describes commit `5e9e090` as it was.

**Verdict: do not merge yet.** Most of Phase 6 works, and the tests are real. But three paths can lose or hide study data, none of them covered by a test, and the release audit is wrong about lint.

## 1. Summary and preservation check

Six commits, 163 files, no file deleted.

| Phase | Delivered | Missing or weaker than planned |
|---|---|---|
| 6.1 Security, licences, editing, B1–B12 | Dependencies, headers, editing, deletion and undo, import undo | Lint fails. No test is named for B10 or B12 |
| 6.2 Learning engine | FSRS-7 settings, sibling spacing, mixing of chapters, safe optimiser | Large jumps are delayed by one review, not removed |
| 6.3 Profiles, snapshots, recovery | Profiles, verified snapshots, epoch resets, recovery mode | Backup and restore were not adapted to profiles. No automatic snapshots |
| 6.4 Course and audio | +197 items, 4 new chapters, listening cards 13 to 164, new voices | About 20 planned files untouched, including `object/decision`, `nouns/gradation`, `spoken/*`, `substitutes-time` and `participles`. Only 3 new Finnish C2 items in the chapters. The plan mapped Suomi 1 and 2 from the syllabus, not from the books |
| 6.5 Design | Search clear button, save bar, app manifest, icons, spacing | – |
| 6.6 Browser tests | Lifecycle and accessibility tests | No test restores a backup with a second profile or after a reset |

**Your earlier work.** Intact: all pages, all 16 packs, the Back button, filters, sign-in, import help, Decks, pack buttons at the right. No item was removed: 1,742 became 1,939.

Changed:

- The Start button of a contrast drill on phones is back under the text, at the left (`src/components/today/TodayScreen.tsx:141`). On 23 December you wrote "left" and I placed it at the right. Phase 6 undid that. Which one do you want?
- Settings lists and pack lists stack the same way on phones, and the bottom bar has smaller labels.

## 2. Live verification matrix

"Read" means that I read the code and did not run it.

| Check | Result | Numbers and notes |
|---|---|---|
| `pnpm typecheck` | Pass | 0 errors |
| `pnpm build`, Nitro 3 | Pass | Exit 0. One notice about large chunks |
| `pnpm test:build` | Pass | |
| `pnpm lint` | **Fail** | 1 error, `src/components/settings/Import.tsx:50` |
| `pnpm check` | **Fail** | Follows from lint. I ran its parts one by one |
| `pnpm test` | Skipped | No such script. `pnpm test:unit` was used |
| `pnpm test:unit` | Partial | 1,051 of 1,052 passed, 0 skipped. `tests/audio/say.test.ts:20` timed out under load and passes alone |
| `pnpm test:e2e` | Partial | 144 of 145 passed, 0 skipped. `tests/e2e/speed.spec.ts:54` measured 119.5 ms against a 50 ms limit while another check of mine used the processor. It passes alone |
| `pnpm audit:ui` | Pass | 192 files, 0 findings |
| `pnpm content:check` | Pass | Includes the compose check |
| Accessibility, WCAG 2.2 AA, light and dark | Pass | 0 violations in the suite. My own scan with a short phone window reported 3 targets half covered by the bottom bar. They pass in a tall window |
| `@tanstack/start-server-core` | Pass | One copy, 1.169.46 |
| Headers on `/_serverFn/*` | Pass | CSP with nonce, no `unsafe-*`, nosniff, DENY |
| Voikko in client files | Pass | 0 |
| Banned AI and speech calls, `computeOptimalSteps` | Pass | 0 |
| `.gitignore`, secrets in git | Pass | Only `.env.example` is tracked |
| B1–B12 tests | Partial | B1–B9 and B11 are named in tests. B10 and B12 are not |
| Edit, delete, bring back | Pass | Editing an item does not update its cards, see P2 |
| FSRS-7, `allowModelOverride: false`, `REAL` columns | Pass | Steps 1 and 10 minutes |
| No 20-day or 53-day jumps | **Fail** | Default weights. Good: 10 min, 1, **23**, 77, 272 days. Easy: 4, **112**, 419 days |
| Sibling spacing, mixing, time zone, optimiser model | Pass | Unit tests |
| One SQLite driver | Pass | `node:sqlite` only for `lock.db` and in tests |
| Connection settings | Pass | wal, NORMAL, foreign keys on, 5,000 ms |
| Checkpoint at shutdown | Pass, read | `src/server/exit-plugin.server.ts:14` |
| Verified snapshots | Pass | Mode 0444, SHA-256 matches, tampering is noticed |
| Memory-only reset | Pass | All 12 logs kept, epoch 2. Delete, epoch change and `REPLACE` refused |
| Recovery mode and Promote | Pass | Writes refused, 409, banner, `pre-promote` snapshot |
| Backup and restore with profiles | **Fail** | See P0 |
| Seeding again | Pass | Same counts and memory values. A deleted item stays deleted |
| At least 150 listening cards | Pass | 164. Sound is made on demand, nothing is prerecorded |
| Azure and ElevenLabs voices | Skipped | No keys here |
| Token wall, half steps, reveal and grade motion | Pass | No animation in the review components |
| Search button, save bar, manifest, icons | Pass | `phase65-polish.spec.ts` |

## 3. Real gaps, bugs and shortcuts

### P0: can lose or hide study data

1. **Restore replaces the wrong database.** It always writes `vire.db`, whichever profile or generation is active: `src/db/backup.server.ts:218`, `src/db/open.server.ts:181-193`, `src/db/cli.ts:43`.
   - After a clean reset, restoring a copy with 12 reviews left 0, with no error. The command line printed "Restored."
   - With a second profile active, restoring rolled the *Default* profile back from 10 reviews to 5. The replaced file is kept in `backups/replaced-*`.
2. **A missing profile file opens as an empty database.** The guard covers only `vire.db`: `src/db/open.server.ts:81-95`. With `gen-0001.db` gone, Vire started with 0 reviews and no warning, although copies existed.
3. **"Undo import" can delete the whole course.** After a full JSON import into a fresh install, undoing it removed all 1,939 items and 3,209 cards. Importing the file again restored nothing. `src/db/import.server.ts:563-569`, `src/db/transfer-service.server.ts:139`.

### P1: wrong results or a broken gate

4. **Importing a file made after a memory reset mixes the study periods.** Epochs are not exported (`src/db/export.server.ts:18-31`) and are invented on import (`src/db/import.server.ts:556-562`). In my test, the current period went from 8 reviews to 4, and two periods were open.
5. **Early intervals still jump.** The cap covers only the first interval (`src/lib/srs/scheduler.ts:89-127`). Good at 23 days matches the older specification, so it is not new, but it misses the goal of this phase. The test allows it: `tests/srs/scheduler.test.ts:111` asks only for more than 2 days.
6. **The page gives up after 15 seconds.** With an answer delayed to 18 seconds, Capture showed "Vire took too long to answer" although the server had answered 200 and saved the text. AI requests may take 60 seconds and use the same limit: `src/components/call.ts:9`, `src/components/capture/CapturePanel.tsx:102`, `src/components/leeches/LeechScreen.tsx:236`. No real AI call was made.
7. **Lint fails** at `src/components/settings/Import.tsx:50`, since `2277d22`. `docs/V0_3_0_RELEASE_AUDIT.md:28` says it passed.
8. **All profiles share one backup folder and one daily copy.** The second profile gets none that day, and the list does not say whose copy is whose. `src/db/open.server.ts:102` and `:168`, `src/db/backup.server.ts:84`.

### P2: should be fixed, no immediate danger

9. **All 197 new items are marked as second-read, with no record of a reader.** `docs/content-review.md` is unchanged, against `docs/content-guide.md:28` and `:88`. The analyser passes them, which does not prove natural Finnish.
10. **Editing an item does not change its cards.** I changed a meaning, and the flip card kept the old answer. The dialog does not say so. `src/db/library-service.server.ts:554`.
11. **A hostile import file can hang Vire.** The epoch number has no upper limit (`src/db/import.server.ts:193`). 60,000 made 60,000 rows. 3,000,000 blocked the process for more than 100 seconds.
12. **Large requests are read before sign-in is checked:** `src/start.ts:34`. Found by reading.
13. **The specifications are behind the code.** Nothing on profiles, snapshots, recovery or epochs. `specs/requirements.md:16` and `specs/architecture.md:97` contradict `src/lib/srs/stage.ts:28` and `src/lib/srs/scheduler.ts:99`.
14. **Automatic snapshots do not exist.** The clean-up for them does (`src/db/snapshots.server.ts:287`), but nothing creates one.

### P3: small

15. `package.json` says 0.2.0, `src/db/snapshots.server.ts:18` says 0.3.0.
16. `migrateLegacyProfile` (`src/db/profiles.server.ts:151`) is called only from tests.
17. Deleting a profile leaves its snapshots on disk: `src/db/profiles.server.ts:289-299`.
18. The release audit names a trigger that does not exist (`_no_replace`; the real one is `_no_reinsert`).

**Until 1 to 3 are fixed,** do not use *Reset to Clean Seed*, *Promote*, a second profile, or *Undo import* of a full JSON file on your real data. With one profile that has never been reset or promoted, restore still targets the right file.

## 4. Memory sync log

- **`CLAUDE.md`:** rewritten, 97 lines. Removed the Phase 5 history. Added the v0.3.0 state, the open data-safety defects, the rules on one driver, generations, epochs, recovery, Voikko, tokens and AI SDK 7, the command table, and how it relates to `AGENTS.md`.
- **`AGENTS.md` and `.agents/`:** not touched. `AGENTS.md` calls `CLAUDE.md` a "historical" reference. `CLAUDE.md` now says that both are current.
- **Auto memory:** it was empty, so there was nothing stale to remove. Four memories were added: the v0.3.0 state and defects, how to verify work by two agents, your direction for the app, and your phone layout wishes.
- **No `MEMORY.md` was written.** In this setup, memories are kept on a server that maintains the index itself, and there is no local memory folder.
