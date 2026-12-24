# Phase 8.2b Implementation Plan: Learn-Before-Test Wave Loop & Vocabulary Pronunciation Guides

Baseline commit: `04a7283` (`main`, post-Phase 8.2).
Status: **Awaiting explicit human approval (`APPROVE PHASE 8.2B`) before editing any application, schema, or curriculum file.**

## Scope & Goals

Ship two focused learning upgrades cleanly on top of Phase 8.2 (`04a7283`) before starting Phase 8.3:
1. **Feature A (Learn-Before-Test Wave Loop):** Introduce unseen items (`notes.introduced_at IS NULL`) in calm micro-waves of 3 to 4 Teach cards (`Teach -> Test -> Mix`) before interleaved retrieval testing, with zero FSRS or `review_logs` pollution during Teach steps.
2. **Feature B (Offline Written Pronunciation Guides):** Provide readable syllable-broken pronunciation guides (`*stressed*` rendered in `IBM Plex Mono` weight `600`, zero all-caps, zero borders) via an offline Finnish syllabification/trap engine for Finnish words and short phrases (`<= 4` words) plus authored region-aware English pronunciation across all 302 eligible English pack items (`kind: 'word' | 'phrase'`, `<= 4` words), strictly anti-spoiler on active production/listening/decision prompts.

## Live State Verified (Read-Only Audit)

- `HEAD` is `04a7283` (`feat(phase8.2): add migration 0007, dual-lane scoped practice, practice_logs, and quick bury`), clean working tree aside from untracked `audit-handoff*` folders.
- Migrations on disk: `0000_init.sql` through `0007_scoped_practice_and_bury.sql` (8 migrations total).
- Reset service path is `src/db/reset-service.server.ts` (`memoryOnlyReset` runs in one transaction and preserves `review_logs` + triggers).
- Eligible English vocabulary items across the 11 English packs (`kind: 'word' | 'phrase'` and `<= 4` words): **302 of 322 items** (`c1-swaps`: 6/6, `english`: 134/140, `idioms-everyday`: 23/30, `idioms`: 4/8, `rare-finds`: 9/12, `slang-american-daily`: 30/30, `slang-american`: 12/12, `slang-british-daily`: 30/30, `slang-british`: 12/12, `slang-genz-social`: 30/30, `slang-genz`: 12/12). The remaining 20 items are sentences or phrases over 4 words and are intentionally omitted.
- `NoteDetail` fields follow the strict rule: optional fields are absent (never `null` or `.default(...)`) when unset so existing Finnish `contentHash` values do not shift unexpectedly.

## EARS Acceptance Checklist

### Feature A: Learn-Before-Test Wave Loop
- **R8.2b.1 (`0008_note_introductions.sql`, Reset & Transfer):**
  - Additive forward-only migration `0008_note_introductions.sql` adds nullable `introduced_at INTEGER` to `notes` and backfills `introduced_at` for existing notes that already have any card with `reps > 0`. Never edits `0000` to `0007` and never rebuilds `notes`, `sessions`, or `review_logs`.
  - `memoryOnlyReset` in `src/db/reset-service.server.ts` clears `notes.introduced_at = NULL` inside the reset transaction while leaving `review_logs` and its 4 triggers untouched.
  - JSON export/import includes `introduced_at` as an optional additive column (`default(null)` for older exports), updates `isPristine`, and carries over `introduced_at` on matched notes during import.
- **R8.2b.2 (Pure Wave Interleaver in `src/lib/srs/queue.ts`):**
  - `Settings` adds `introduceBeforeTest: z.boolean().default(true)`.
  - Pure `waveSizes(n)` partitions queued unintroduced new items (`state === 0`, `reps === 0`, `introducedAt === null`) into micro-waves of 3 to 4 (`waveSize = 4` max; `3` when dividing 6 to 9 evenly: `6 -> [3,3]`, `7 -> [4,3]`, `8 -> [4,4]`, `9 -> [3,3,3]`, `10 -> [4,3,3]`).
  - Pure `interleaveWaves` orders Today and Lane A Scheduled Topic Study queues by wave, deterministically shuffling each wave's test cards (seeded from `studyDay` + wave index, avoiding 0-lag back-to-back testing of the last-taught card when possible) and mixing due review cards proportionally across waves while preserving sibling burying and Tier 1 to 3 ordering.
  - Pure `nextWaveTeach` derives the active Teach step from the session's immutable `queue` and live `introduced_at` state so browser reloads mid-wave resume cleanly without extra `sessions` columns.
  - Focused Cram (`practice_mode = 'cram'`) and Contrast Drills (`confusion_set_id IS NOT NULL`) never inject Teach steps.
- **R8.2b.3 (Calm Teach Card UI, `markIntroduced` & Settings Toggle):**
  - `TeachCard.tsx` renders in `0 ms` with Nordic editorial hierarchy: `New item · <chapter or pack> · <n> of <wave> to learn` (`data` type), headword (`headword` type), right-side picture if present, `<Pronunciation />` + audio `PlayButtons` (`A` / `Shift+A`), standard/spoken registers side-by-side (`R` to switch), concise meaning/nuance, and 1 to 2 examples.
  - Zero answer input and zero `1` to `4` grade buttons on Teach steps.
  - Bottom action bar (`>= 44x44px` mobile targets):
    1. Primary filled: `Got it, test me next` (`Space` / `Enter`) -> `markIntroduced({ sessionId, cardId, testNow: false })` (sets `notes.introduced_at = now`, writes 0 `review_logs` rows and 0 FSRS `cards` changes).
    2. Secondary: `I already know this` (`K`) -> `markIntroduced({ sessionId, cardId, testNow: true })` (sets `notes.introduced_at = now` and pins the card for immediate retrieval testing).
    3. Quiet: `Bury until tomorrow` (`B`) -> `buryCard({ cardId, days: 1, siblings: true })` (leaves `introduced_at = NULL` and removes the item from today's wave).
  - `markIntroduced` is a `POST` server function excluded from `RECOVERY_ALLOWED_FNS` (enforcing HTTP `409 RECOVERY_MODE_READ_ONLY` in Recovery Mode) with explicit client timeout in `tests/ui/time-limits.test.ts`.
  - `/settings` adds one `<Check>` toggle: `Introduce new items before testing` (default checked) under Study.

### Feature B: Offline Written Pronunciation Guides
- **R8.2b.4 (Schema, Offline Finnish Engine & English Backfill):**
  - Extend `NoteDetail` in `src/lib/shared/content.ts` with optional `pronunciation: z.object({ respelling, ipa?, spokenRespelling? }).optional()`.
  - Add pure offline `src/lib/finnish/pronunciation.ts` for Finnish `word`/`phrase` items with `<= 4` whitespace-separated words (returns `null` for sentences, dialogues, or `> 4` words): CV syllable splitting preserving long vowels (`aa..öö`) and 18 Finnish diphthongs, primary stress on syllable 1 marked with `*...*` (never all-caps), middle-dot (`·`) syllable boundaries, readable cues for Finnish traps (`nk` -> `ngk`, `ng` -> `ng·ng`, geminate pauses `k·k`/`t·t`/`p·p`, long vowels vs short vowels such as `tuli`/`tuuli`/`tulli`, `pankki`, `kengät`, `kahdeksan`/`kaheksan`), active register support (`standard` vs `spoken`), and `NoteDetail.pronunciation` override support for irregular loanwords (`pizza`, `shampoo`, `show`, `bussi`).
  - Extend `scripts/compose-content.ts` to parse optional `pron:`, `ipa:`, and `spoken-pron:` lines on notes.
  - Author accurate region-aware `pron:` (and optional `ipa:`) across all 302 eligible items in the 11 English packs under `curriculum/packs/`, recompile via `pnpm content:compose`, and verify `pnpm content:check` passes with 0 errors and 100% idempotent seeding.
- **R8.2b.5 (Calm Anti-Spoiler `<Pronunciation />` Display & Editing):**
  - Build `src/components/ui/Pronunciation.tsx` parsing `*stressed*` markers into `IBM Plex Mono` (`type-data`, `13/20`, `text-ink-muted` unstressed, `font-semibold text-ink` stressed) with `aria-label="Pronunciation"`, zero all-caps, zero borders/boxes, zero em dashes.
  - Display on: (1) `TeachCard.tsx` below headword, (2) `NoteScreen.tsx` below headword + editable fields in `EditNoteDialog` (`NoteDialogs.tsx`), (3) `Answer.tsx` after reveal below revealed answer headword, (4) `Prompt.tsx` before reveal ONLY on recognition `flip` cards where the prompt is the target word/phrase itself.
  - Never render pronunciation before reveal on `listen`, `typed`, `register`, `upgrade`, or `decide` cards (neither in visual DOM nor accessibility tree).
  - Allow optional `pronunciation` in AI capture schema while keeping offline Finnish generation and manual editing available with zero API keys.

## Exact File Touch List

### Database, Schema & Services
- `src/db/migrations/0008_note_introductions.sql` (new) & `src/db/migrations/meta/_journal.json`
- `src/db/schema.ts`: add `notes.introducedAt`
- `src/db/reset-service.server.ts`: clear `notes.introduced_at = NULL` in `memoryOnlyReset`
- `src/db/import.server.ts`: optional `introduced_at` in `ROW_SCHEMAS.notes`, `isPristine`, and matched-note adoption
- `src/db/repo.server.ts`: select `introducedAt` / `reps` on `LightCard` and `liveQueue`; add `markNoteIntroduced`, `teachCardContent`, and note `pronunciation` persistence on edit
- `src/db/study-service.server.ts`: wave queue ordering, `view.teach` resolution, `markIntroduced` service, anti-spoiler pronunciation fields on `StudyCard`
- `src/db/library-service.server.ts`: pass `pronunciation` through `editNote`
- `src/server/study.ts`, `src/server/study-handlers.server.ts`: wire `markIntroduced` (`POST`, Recovery Mode 409 blocked)
- `src/lib/capture/enrich.server.ts` (or capture prompt module): optional `pronunciation` field for English words/short phrases

### Pure Engines & Shared Contracts
- `src/lib/finnish/pronunciation.ts` (new): offline Finnish syllabification & pronunciation guide generator + shared eligibility/resolution helper
- `src/lib/srs/queue.ts`: `waveSizes`, `interleaveWaves`, `nextWaveTeach` integrated into `buildQueue` & `buildScopedQueue`
- `src/lib/shared/scheduling.ts`: `introduceBeforeTest` setting (default `true`)
- `src/lib/shared/content.ts`: `PronunciationGuide` and optional `NoteDetail.pronunciation`
- `src/lib/shared/study.ts` & `src/lib/shared/study-api.ts`: `TeachCard`, `SessionView.teach`, `MarkIntroducedInput`, `StudyCard` pronunciation fields, `markIntroduced`
- `src/lib/shared/library.ts`: optional `pronunciation` in `EditNoteInput`

### UI Components & Client Wiring
- `src/components/ui/Pronunciation.tsx` (new): `*stressed*` mono renderer (`DESIGN.md` S09/S12 compliant)
- `src/components/review/TeachCard.tsx` (new): calm Teach card sheet with `Got it, test me next`, `I already know this`, `Bury until tomorrow`
- `src/components/review/ReviewScreen.tsx`, `src/components/review/useReview.ts`, `src/components/review/machine.ts`, `src/components/review/Prompt.tsx`, `src/components/review/Answer.tsx`
- `src/components/keys/keymap.ts`: add `know` (`K`) and `bury` (`B`) single-key commands (gated by `singleKeyShortcuts`)
- `src/components/study-client.ts`: expose `markIntroduced` and `buryCard`
- `src/components/settings/SettingsScreen.tsx` & `src/components/settings/form.ts`: `Introduce new items before testing` toggle
- `src/components/words/NoteScreen.tsx` & `src/components/words/NoteDialogs.tsx`: show and edit pronunciation guide on `/note/:id`

### Curriculum & Compiler
- `scripts/compose-content.ts`: parse optional `pron:`, `ipa:`, `spoken-pron:` lines
- `curriculum/packs/{c1-swaps,english,idioms,idioms-everyday,rare-finds,slang-american,slang-american-daily,slang-british,slang-british-daily,slang-genz,slang-genz-social}/*.txt` + compiled `src/content/packs/*.json` via `pnpm content:compose`

### Tests
- `tests/finnish/pronunciation.test.ts` (new): TDD unit tests for Finnish syllabification, diphthongs, long vowels, geminates, traps (`pankki`, `kengät`, `kahdeksan`/`kaheksan`, `tuli`/`tuuli`/`tulli`), loanword overrides, register switching, sentence omission (`> 4` words), and anti-spoiler resolution
- `tests/srs/teach-wave.test.ts` (new): TDD unit tests for `waveSizes`, `interleaveWaves`, `nextWaveTeach`, zero FSRS/`review_logs` pollution on `markIntroduced`, `I already know this` immediate test pin, `Bury` leaving `introduced_at = NULL`, Memory-Only Reset clearing `introduced_at`, export/import round-trip, and Recovery Mode 409 on `markIntroduced`
- `tests/e2e/teach-wave.spec.ts` (new): Playwright E2E walking Teach Wave -> Mixed Quiz -> FSRS graduation + pronunciation visibility & anti-spoiler checks + `@axe-core/playwright` WCAG 2.2 AA in Light and Dark modes
- Updates to `tests/ui/time-limits.test.ts`, `tests/ui/keymap.test.ts`, `tests/ui/machine.test.ts`, `tests/ui/drawer.test.ts`, `tests/server/production-guard.test.ts`, `tests/srs/scoped-practice.test.ts` (migration count `9`), `tests/srs/database.test.ts` (cold migration `0005 -> 0008`), and existing E2E quiz helpers (`tests/e2e/helpers.ts`) where pre-existing quiz-only specs expect direct testing without regressing any assertion.

## Verification & Rollback Plan

1. **Sequential 8-gate verification** (strictly one command at a time on 8 GB M1, dev/demo server stopped before build):
   - `pnpm typecheck`
   - `pnpm lint`
   - `pnpm audit:ui`
   - `pnpm content:check`
   - `pnpm build` then `pnpm test:build`
   - `pnpm exec vitest run --maxWorkers=2`
   - `pnpm test:e2e`
   - Dual-viewport visual check at `390x844` and `1440x900` (Light and Dark) verifying Teach card hierarchy, readable `Pronunciation` line, zero overflow, zero console errors, and all 21 preserved choices.
2. **Rollback:**
   - Phase 8.2b will be committed cleanly as one revertible commit on top of `04a7283` (or two tight commits if separating the English pronunciation content backfill from the Teach-Wave engine makes review/revert cleaner, with every gate passing before committing).
   - Because `0008_note_introductions.sql` is purely additive (`ALTER TABLE notes ADD COLUMN introduced_at`), pre-migration verified safety snapshots are taken automatically on upgrade, and reverting the commit leaves no destructive schema changes on existing user data.
