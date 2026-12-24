# Phase 7: the brief and what was agreed

The one plan for Phase 7. Part 1 says where the repository differs from the brief, and what the user approved with it. Part 2 is the brief, word for word. **Where they differ, Part 1 holds.** Requirement ids (`R7.x.x`) are those of Part 2.

## Part 1: agreed on 2026-12-24

The user approved Phase 7.1 with these suggestions and dropped none. The five scoping questions have not been answered; the defaults below hold until they are.

| Question | Default |
|---|---|
| Order | Finnish (7.2 to 7.4) before English slang (7.5) |
| Finnish reader | None yet, so unread items stay `needs-review` |
| Voice and AI key | None. The test clips use the voices of the Mac |
| Goal | Daily life in Tampere first, YKI too |
| Use | One person, private network |

**Working order.** Phase 7.1 is built in parts, each with the eight checks and its own commit: 0 pictures, A groundwork, B English fields and search, C phone, D voices. One agent works at a time.

### Where the repository differs from the brief

- **Preserved choices:** the brief lists 17 and says 19. The full 19 are in Part 3.
- **Pages of 50:** the word list had them already. What still loaded a whole pack was its introduction.
- **Daily copies:** backups were made every study day and before a migration already. Snapshots come on top.
- **Unread Finnish:** Phase 6.4 added 197 items, 177 Finnish and 20 English. All 197 count as unread.
- **Listening:** in housing, health, transport and work, 76 of 80 cards have only easy wrong answers. The exact list is made in 7.4.
- **Folders:** packs are in folders by topic (`core`, `health`, `slang-british`), not `fi*` and `en*`.
- **Already there:** *sovittaa* and *ahdistaa* have items. *Settled* was right in the code; only the specs were behind.

### Changes to later phases

- **7.2 Pictures (REQ-029):** 271 are drawn, 117 in use. The other 154 wait for words that belong in 7.2 anyway. A picture alone is no reason to add a word. About 20 cards try the picture as the question. Those need an English description for screen readers that does not hold the Finnish word, and a person who has not seen the word has to recognise the picture. Vague ones (*kuntosali*, *ravintola*, most feelings) are shown only after the answer. No pictures for abstract words, grammar or slang.
- **7.2 Words:** a word that has an item is not added again. A word that can be pictured gets a picture card in place of a plain meaning card, so the number of cards does not grow.
- **7.3 Order:** the sentence builder first, used for two weeks, then the visual guides. It starts as an exercise inside the chapter, because a new card mode would mean rebuilding the cards table.
- **7.3 Drawings:** the "Object House" and the plural partitive chart in the Suomi books are credited to Elina Nurminen, 2013. Vire gets a guide of its own, with another name, drawing, order and examples.
- **7.5 Batches:** a batch of slang starts only when the user has read the one before. The full target is about 460 to 540 items and 920 to 1,620 cards, against 3,209 cards in the whole course now. Rude and Gen Z items are for recognition. *Backfire* is not a phrasal verb. *Brassic*, *pony* and *canon event* wait until someone confirms that they are widely understood.

**Not in Phase 7:** a third language, Finnish vocabulary above B2, hosting on the open internet, and pictures made by a paid service.

## Part 2: the brief as the user gave it

You are executing Phase 7 on the live **Vire** brownfield repository (baseline `main` at `75b8d80`). Read `CLAUDE.md`, `AGENTS.md`, `DESIGN.md`, `specs/requirements.md`, and `audit-handoff-v030/` before proposing any plan.

### Operating Protocol (Strict)

1. **Plan Mode & Human Approval Gate First (Phase 7.0):**
   - Do NOT edit any code, schema, migration, or content file until Phase 7.0 finishes and I explicitly reply `APPROVE PHASE 7.X`.
   - Start every subsequent phase (`7.1` through `7.5`) by presenting a tight execution plan, file touch list, and EARS acceptance checklist, then pause for my approval before modifying files.
2. **Zero Self-Certification:**
   - Never claim a check passed without pasting real command output from this run.
   - At the end of every phase, report two lists: (a) what shipped with exact file paths and test counts, and (b) what was planned or discovered and intentionally left out.
3. **8 GB MacBook Air M1 Discipline:**
   - Never run heavy verification suites concurrently (`pnpm check` runs five tools at once and causes false failures). Run checks strictly one at a time in sequence.
   - Never run `pnpm build` while a live dev/preview server is serving from the same directory.
4. **CLAUDE.md & Dual-Agent Hygiene:**
   - Keep `CLAUDE.md` lean and factual. Do NOT delete, overwrite, or break `AGENTS.md` or `.agents/`. Update `AGENTS.md` only to remove its stale claim that `CLAUDE.md` is historical.
   - Update Claude auto-memory only with durable verified architecture facts, never transient task noise.
5. **Subagent Orchestration (`.claude/agents/`):**
   - Configure and use isolated subagents with strictly non-overlapping write ownership:
     - `platform-engineer`: `src/start.ts`, `src/db/`, `src/lib/srs/`, `src/lib/audio/`, `src/lib/shared/`, `scripts/`, `specs/`, `package.json`
     - `finnish-pedagogy-engineer`: `curriculum/chapters/`, `curriculum/packs/fi*`, `src/lib/finnish/`, Finnish exercise engines
     - `english-content-engineer`: `curriculum/packs/en*`, English deduplication and metadata schema helpers
     - `ui-ux-engineer`: `src/components/`, `src/routes/`, `DESIGN.md`, CSS tokens
     - `qa-security-auditor` (**read-only**, zero write permissions): runs sequential verification gates, audits security/privacy, checks WCAG 2.2 AA and dual-viewport screenshots, and verifies all 19 preserved user choices.

---

### Immutable Engineering & Product Invariants (NEVER VIOLATE)

#### Technical Invariants (from `CLAUDE.md`)
- Use `S90` (days to 90% predicted recall), never raw FSRS-7 `stability` as days.
- Always resolve the active profile DB (`vire.db` or `profiles/<id>/gen-NNNN.db`). Never hardcode `vire.db`.
- Keep `review_logs` strictly append-only with all 4 triggers intact. Never use `REPLACE`.
- Never copy `epoch_id` across databases.
- Use one SQLite driver for live data and never copy a live DB file.
- Keep `src/lib/shared/follow.ts` updating cards when notes are edited.
- Respect the 04:00 study-day rollover (inject deterministic clock mocks in unit/E2E tests so tests never flake near 04:00).
- Add explicit timeout entries and update `tests/ui/time-limits.test.ts` for any slow client request.
- Author all content in `curriculum/` and compile via `pnpm content:compose`. Never hand-edit generated JSON.
- Keep `@yongsk0066/voikko` (GPL) strictly server-only.
- Drizzle migrations must be additive and forward-only. Never edit prior migrations (`0000`–`0005`).
- Never use `computeOptimalSteps`, `generateObject`, `streamObject`, or OpenAI `tts-1`, `tts-1-hd`, `gpt-4o-mini-tts`.

#### User-Preserved UX & Product Choices (Verify in Every Phase)
1. Phone pack rows: `Show words` and `Start pack` stacked on the right with minimal top spacing (document this exception in `DESIGN.md`).
2. Phone contrast drill `Start` button: left-aligned beneath the text.
3. Dropdown arrows: slightly larger and inset away from the edge.
4. Bottom navigation icons: Sun (Today), `FI` (Finnish), dictionary (Words), stacked sheets (Decks), brain (Memory).
5. Visible Back button on every inner page and `Back to packs` on open packs.
6. Decks = multi-language hub (`/english` redirects there). Words = Finnish only.
7. Preserve all 6 niche English packs (`slang-british`, `slang-american`, `slang-genz`, `idioms`, `c1-swaps`, `rare-finds`).
8. Preserve level, progress, and order (`recently seen`) filters across Finnish, Words, and Decks.
9. Preserve import helper prompt file and manual template.
10. Preserve private-network multi-device sign-in (never expose to open internet).
11. Preserve `Edit` and `Suspend` in the post-mistake panel, and card-follow messages on edit.
12. Preserve the 5x default-weight interval cap (ends when personal weights activate).
13. Preserve general spoken Finnish as default spoken form, regional Tampere forms opt-in recognition-only (off by default).
14. Zero streaks, points, badges, confetti, or praise rewarding pressing Good.
15. Zero animation on card reveal or grade. 100% keyboard operable.
16. Preserve offline / zero-API-key usability, profiles, snapshots, per-profile backups, and recovery mode.
17. Write all Finnish explanations and English definitions in Vire's original wording (never copy text from Suomi 1–6 PDFs or dictionaries).

---

### Phased Execution Roadmap & EARS Requirements

#### Phase 7.0: Live Repo Reconciliation & Human Approval Gate (Read-Only)
1. Reconcile `git status`, `git log -5`, `package.json`, `src/start.ts:34`, `src/lib/srs/queue.ts`, `src/lib/audio/cloud.server.ts`, `src/components/words/WordsScreen.tsx`, and `.claude/agents/`.
2. Ask me these 5 scoping decisions before starting Phase 7.1:
   - Priority order: Do you want Finnish pedagogy (`7.2`–`7.4`) before English slang (`7.5`), or move `7.5` directly after `7.1`?
   - Native Finnish review: Do you have a Finnish speaker/teacher lined up to review the 177 Phase 6.4 items and 7 `needs-review` items?
   - Cloud voice / AI budget: Which provider key (if any) will you test for the 30-clip audio check and one real AI capture check?
   - Finnish goal focus: Daily Tampere life, YKI exam prep, or both?
   - Deployment horizon: Confirm Vire remains single-user / private-network for Phase 7.
3. Propose the exact subagent definitions for `.claude/agents/` and the Phase 7.1 plan. **STOP and wait for `APPROVE PHASE 7.1`.**

---

#### Phase 7.1: Security, Spec Alignment, Scale Foundations & Audio Gate
**Goal:** Eliminate P2 debt, align docs with live code, prepare search/filters/schema for 500+ English items, fix mobile crowding, and run a real audio/voice quality check.

**EARS Requirements:**
- **R7.1.1 (Auth Ordering):** WHEN an unauthenticated client sends a request to a protected route, THE SYSTEM SHALL reject the request with `401` BEFORE reading or buffering the request body in `src/start.ts`.
- **R7.1.2 (Snapshot Hygiene):** WHEN a profile starts a new study day or precedes a migration, THE SYSTEM SHALL create an automatic verified snapshot (SHA-256 + integrity check) respecting existing retention cleanup. WHEN a user deletes a profile, THE SYSTEM SHALL remove that profile's orphan snapshots from disk.
- **R7.1.3 (Repo & Doc Reconciliation):** THE SYSTEM SHALL remove the leftover `undefined/` folder, unify the app version string across `package.json` and snapshot code, update `specs/` (profiles, snapshots, recovery mode, study epochs, settled = `S90 >= 3d` and `>= 2` successful days), record the phone pack-row button exception in `DESIGN.md`, fix `AGENTS.md`'s reference to `CLAUDE.md`, and mark `docs/V0_3_0_RELEASE_AUDIT.md` as superseded by `docs/CLAUDE_VERIFICATION_REPORT.md`.
- **R7.1.4 (Structured English Metadata & Deduplication):** THE SYSTEM SHALL extend the optional `notes.data` Zod schema in `src/lib/shared/content.ts` with `region`, `rudeness`, `currency`, `checkedAt`, `tier`, `emotionalTone`, `registerBoundary`, `neutralEquivalent`, `literalMeaning`, and `origin` (requiring zero destructive DB migration). WHEN `pnpm content:check` runs, THE SYSTEM SHALL normalize English headwords (lowercased, articles stripped, punctuation folded) and fail if any duplicate lemma exists across English packs.
- **R7.1.5 (Search, Filters & Scale Pagination):** THE SYSTEM SHALL index `region`, `rudeness`, `currency`, `neutralEquivalent`, and `nuance` in FTS5 (updating existing rows while preserving user-edited notes). WHEN a user opens a pack in `WordsScreen.tsx`, THE SYSTEM SHALL fetch lightweight pack metadata plus paginated 50-item slices rather than the entire pack payload. THE SYSTEM SHALL add `region`, `rudeness` (including a `Safe at work` preset), and `tier` filters on Decks packs.
- **R7.1.6 (Mobile UX Polish):** WHILE viewing Finnish or an open pack on a `390px` viewport, THE SYSTEM SHALL collapse filter controls behind one toggle button so the first chapter or word starts above the fold, display a non-locking `Next chapter` suggestion at the top of Finnish and on Today, render Decks packs grouped under parent category headings, and move `Mark as doubtful`, `Edit item`, and `Delete item` below the nuance and examples on item pages. WHEN browser font scale doubles on mobile, THE SYSTEM SHALL prevent dropdown label clipping and bottom-bar control overlap.
- **R7.1.7 (Region-Aware TTS & Human Audio Check):** WHEN synthesizing English audio in `src/lib/audio/cloud.server.ts`, THE SYSTEM SHALL route voices by `detail.region` (`en-US`, `en-GB`, `en-AU`) instead of defaulting American items to `en-GB-SoniaNeural`. THE SYSTEM SHALL provide a CLI script (`scripts/audio-audition.ts`) that renders 30 sample clips (20 Finnish standard/spoken + 10 English US/UK) into a local temp folder for human listening sign-off before Phase 7.4.

---

#### Phase 7.2: Suomi 1–6 Foundations, Communicative Dialogues & Review Hygiene
**Goal:** Close every A1–A2 content gap found against Suomi 1–6 and enforce honest review provenance.

**EARS Requirements:**
- **R7.2.1 (Foundations Pack):** THE SYSTEM SHALL add `fi.pack.foundations` in `curriculum/packs/` covering missing Suomi 1–4 core sets: numbers 0–1,000, ordinals 1–100 + 3 Finnish date formats, all 7 weekdays (including `torstai`), all 12 months (including `elokuu`, `lokakuu`, `marraskuu`, `joulukuu`), all basic colours, extended family (`täti, setä, eno, serkku, isoisä, isoäiti, kumppani`), clothes + dressing verbs (`pukeutua, pukea, riisua, sovittaa`), hobbies, and personality/appearance antonym pairs.
- **R7.2.2 (Targeted Chapter Merges):** THE SYSTEM SHALL merge high-value missing rules and items from Suomi 1–6 into existing chapter slugs:
  - `fi.sentences.possession`: non-partitive negative states (`mulla ei ole nälkä / jano / kylmä / kiire`)
  - `fi.sentences.necessity`: spoken `ei tarvi / ei tartte` vs prohibition `ei saa`
  - `fi.sentences.tunneverbit`: `naurattaa, nukuttaa, itkettää, janottaa, palelee, huimaa, kaduttaa, ahdistaa`
  - `fi.nouns.comparison`: `yhtä ... kuin` equality + irregular superlatives (`pisin, lämpimin, eniten, parhaiten`)
  - `fi.nouns.partitive`: countable vs uncountable (`monta + sg. partitive` vs `paljon + pl. partitive`)
  - `fi.nouns.inner-cases` / `outer-cases`: `koti` triad (`kotona/kotoa/kotiin`) + `kävellen` exception
  - `fi.rections.from` / `at`: `tykätä` (verb or `-sta`) vs `pitää` (noun `-sta` only), `kiitos + -sta`, `kysyä/saada + -lta`, and sensory verbs (`näyttää/kuulostaa/tuntua/maistua + -lta`)
  - `fi.verbs.past`: spoken negative past (`me ei menty`, `me ei puhuttu`, `ne ei mennyt`)
  - `fi.verbs.conditional`: spoken `-i` drops (`olis, tulis, pitäis, lähdettäiskö, olispa`) and 3-step politeness ladder
  - `fi.pack.health` & `fi.pack.work`: pain syntax triad (`kipeä / särkee / sattuu`) and thesis/relative-time vocabulary (`gradu, dippatyö, toissa, vuoden päästä`).
- **R7.2.3 (Communicative Mini-Dialogues Pack):** THE SYSTEM SHALL add `fi.pack.everyday-dialogues` featuring short 3–4 turn exchanges with an open learner turn covering introductions, cafés/shops, asking directions, inviting/scheduling/declining (`käykö sulle, en pääse, palataan`), expressing/challenging opinions (`musta, niin minäkin / en minäkään`), and circumlocution (`se on sellainen/semmonen`, `sen avulla voi`).
- **R7.2.4 (Honest Provenance & Leveling):** THE SYSTEM SHALL default all newly authored items to `needs-review` until a human review record is logged, surface a review queue filter for the 177 unverified Phase 6.4 items and 7 flagged `needs-review` items, rename the misleading Tampere listening sub-group accurately, and label the Finnish course honestly as strong through B1 with introductory B2–C1.

---

#### Phase 7.3: Active Finnish Pedagogy Engine (Pilot on 5 Core Chapters)
**Goal:** Shift Finnish practice from single-word cloze to active sentence production, visual mental models, and transfer-based remediation.

**EARS Requirements:**
- **R7.3.1 (Sentence-Transformation Builder):** THE SYSTEM SHALL implement a keyboard-accessible sentence builder exercise type where the learner arranges clause chunks and inflects base words, validated against canonical answers, accepted word-order variants, and Voikko morphological checks. Pilot across 5 chapters: `fi.object.decision`, `fi.sentences.possession`, `fi.sentences.necessity`, `fi.sentences.existential`, and `fi.sentences.tunneverbit`.
- **R7.3.2 (Generalized Decision Trees & Visual Mental Models):** THE SYSTEM SHALL generalize `decisionSteps` beyond `fi.object.decision` and ship calm, token-styled interactive visual guides in Vire's own wording for: Vowel Harmony Gate + compound splitter (`fi.sounds.harmony`), Object House 3-room + accusative map (`fi.object.decision`), Container vs Surface spatial grid (`fi.nouns.inner-cases` / `outer-cases`), Plural Partitive stem router (`fi.nouns.plural-stem`), 4-Tense Timeline (`fi.verbs.perfect`), and a unified filterable 15-type nominal + KPT A/B matrix (`fi.nouns.gradation`).
- **R7.3.3 (Inline Try It Micro-Checks):** WHEN a learner reads any section of the 5 densest chapters (`fi.verbs.past`, `fi.nouns.basic-forms`, `fi.nouns.plural-stem`, `fi.nouns.gradation`, `fi.sentences.substitutes-reported`), THE SYSTEM SHALL render 1 inline active retrieval prompt immediately after the section with instant diagnostic feedback (not affecting FSRS scheduling).
- **R7.3.4 (Transfer-Based Mistake Remediation):** WHEN a learner fails a card or selects `Unsure of the rule`, THE SYSTEM SHALL offer a sibling transfer sentence testing the same rule (when available) instead of only re-prompting the identical card, include a direct anchor link to the relevant chapter section, and offer a targeted 5-card rule micro-drill when the same rule records `>= 3` misses across different cards.

---

#### Phase 7.4: Connected-Speech Listening & Ear Training (Gated on Phase 7.1 Audio Sign-Off)
**Goal:** Turn listening from single-word vocabulary guessing into genuine Finnish ear training.

**EARS Requirements:**
- **R7.4.1 (Minimal-Pair Hardening):** THE SYSTEM SHALL replace the 84 easy listening distractors (differing by `>= 4` letters) across `fi.pack.housing`, `fi.pack.health`, `fi.pack.transport`, and `fi.pack.work` with phonetically close 1–2 letter minimal pairs or morphological contrasts.
- **R7.4.2 (Spoken Finnish & Boundary Gemination Audio):** THE SYSTEM SHALL add at least 2 sentence-level listening cards (comprehension, `kirjakieli <-> puhekieli` audio matching, or short dictation) to each of the 10 `fi.spoken.*` chapters and to `fi.sounds.boundary` (and `fi.sounds.length`).
- **R7.4.3 (Offline & Cost Guardrail):** IF no cloud TTS key is configured, THE SYSTEM SHALL fall back cleanly to local audio/Piper/macOS `say` or degrade listening cards gracefully without blocking the queue.

---

#### Phase 7.5: Mainstream English Slang & Colloquial Expansion (Batched & Paced)
**Goal:** Add 100–150+ high-frequency, culturally durable mainstream expressions per major category in tiered sub-packs without flooding the FSRS queue.

**EARS Requirements:**
- **R7.5.1 (Queue Pacing & Pack Grouping):** THE SYSTEM SHALL add an opt-in `Mix new cards across started packs` toggle in `src/lib/srs/queue.ts` (round-robin across active packs) and enforce Tier 1 -> Tier 2 -> Tier 3 new-card ordering inside tiered packs. THE SYSTEM SHALL group Decks packs under parent category headings (`British Slang`, `American Slang`, `Gen Z & Internet`, `Everyday Idioms & Reactions`, `Precision & C1 Swaps`).
- **R7.5.2 (Batched Zero-Duplicate Seeding):** THE SYSTEM SHALL seed new mainstream entries in reviewable thematic sub-packs of 25–35 items each (targeting +120–140 British, +120–140 American, +100–120 Gen Z & Internet, and +120–140 Global Everyday Idioms & Reactions, with Everyday Phrasal Verbs as Batch 7.5b), passing `pnpm content:check`'s deterministic cross-pack duplicate check with zero collisions against existing packs.
- **R7.5.3 (C1–C2 Card Quality):** EVERY new English slang/colloquial item SHALL populate `region`, `rudeness`, `currency`, `checkedAt`, `tier`, `emotionalTone`, `registerBoundary`, `neutralEquivalent`, at least 2 natural `examples`, and 2–3 nuanced `near` contrasts, default to `needs-review`, and generate 2–3 active cards (contextual recognition first for Gen Z/rude/regional items, plus register-swap and nuance-discrimination `decide` drills).
- **R7.5.4 (Idempotent Seeding):** WHEN `pnpm content:compose` and seed scripts run repeatedly against an existing profile DB, THE SYSTEM SHALL insert only missing items, never overwrite user-edited notes, and never disturb `review_logs` or `study_epochs`.

---

### Mandatory Sequential Verification Gates (Run After EVERY Phase)

Execute strictly ONE command at a time and paste real summary output:
1. `pnpm typecheck` (0 errors)
2. `pnpm lint` (0 errors)
3. `pnpm audit:ui` (0 findings across all files)
4. `pnpm content:check` (0 schema, Voikko, or English duplicate errors)
5. `pnpm test:unit` (all passing, 0 skipped, including new tests that failed before fixes)
6. `pnpm build` (only with dev server stopped) then `pnpm test:build`
7. `pnpm test:e2e` (all passing, 0 skipped, 0 flaky, including `@axe-core/playwright` WCAG 2.2 AA in Light and Dark modes)
8. Dual-viewport visual check (`390px` and `1440px`, Light and Dark) verifying zero horizontal scroll, zero console errors, and all 19 preserved UX choices.

Begin **Phase 7.0** now: inspect the repo, present your reconciliation notes and `.claude/agents/` layout, ask the 5 scoping questions, and wait for my approval.

## Part 3: the 19 choices to keep

Checked at the end of every phase.

1. Pack rows on a phone: "Show words" and "Start pack" stacked at the right, little space above them.
2. Drop-down arrows a little larger, away from the edge.
3. Few icons. In the bar: sun, FI, dictionary, stacked sheets, brain.
4. A visible way back on every inner page.
5. Decks for every language and any deck; `/english` leads there. Words is for Finnish only.
6. The six niche English packs.
7. Filters on Finnish, Words and Decks: level, progress, order with "recently seen".
8. Import help: a prompt file for an AI, and a template to fill in by hand.
9. Sign-in for other devices through a private network, never the open internet.
10. Edit and Suspend in the panel after a mistake.
11. Cards follow when an item is edited, with a message that says so.
12. The 5-times limit on growing gaps with the default weights.
13. General spoken Finnish as the normal spoken form. Regional forms for recognition only, off by default.
14. No streaks, points, praise or anything that rewards pressing Good.
15. No animation on reveal and grade. Everything possible from the keyboard.
16. Reviews are never lost: append-only log, epochs, backups for each profile.
17. Profiles, snapshots and recovery mode keep working.
18. Everything works without a network and without API keys.
19. Both rule sets stay: `CLAUDE.md`, and `AGENTS.md` with `.agents/`.

Also kept: on a phone, "Start" of a contrast drill stands at the left under the text. All explanations and definitions are in Vire's own words.
