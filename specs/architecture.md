# Vire architecture

Status: approved at Gate 1 on 2026-12-23. Library facts come from `docs/research-notes.md`; facts marked *measured* come from running the packages on this machine on 2026-12-23.

## 1. Shape

One Node process on the user's Mac serves the interface and owns the data. The browser holds no data of record.

```
Browser (127.0.0.1)                     Node 24, one process
┌───────────────────────┐   server     ┌──────────────────────────────────────────┐
│ routes, components    │   functions  │ src/server    validate, authorise, call   │
│ TanStack Query cache  │ ───────────▶ │   ├ src/lib/srs    pure scheduling        │
│ keyboard layer        │              │   ├ src/db         Drizzle, SQLite file   │
│ audio player          │ ◀─────────── │   ├ src/lib/nlp    Voikko WASM            │
└───────────────────────┘   /audio/    │   ├ src/lib/ai     model provider ──────▶ internet
                                       │   └ src/lib/audio  cache, voices ───────▶ internet
                                       └──────────────────────────────────────────┘
                                         worker thread: optimiser                 
```

Data lives in `~/Library/Application Support/Vire/` (`vire.db`, `profiles.json` and `profiles/`, `backups/`, `snapshots/`, `audio/`), or in `VIRE_DATA_DIR`. It is outside the repository, so no git command can touch it. Only `pnpm start` and the restore command may open that folder. `pnpm dev` and `pnpm db:migrate` use `./.data-dev`, tests use temporary folders, and opening the real folder from either throws an error. A lock allows one running instance per folder: an open transaction on the empty file `lock.db`, which the system releases when the process ends, also after a crash. `vire.lock` names the owner. This matters because you will be studying while later phases are being built.

"Offline" therefore means that the Mac has no internet. Study is unaffected, because the server is local.

**Using it on a phone.** The layout works at 390px, but a server that listens only on the Mac cannot be reached from a phone by itself. Tailscale on both devices passes requests on to it. See decisions D9 and D17.

## 2. Directories and owners

| Path | Contents | Owner |
|---|---|---|
| `src/lib/srs/` | scheduler, `s90`, queue, sessions, remediation, leeches, statistics | platform |
| `src/db/` | schema, migrations, repositories, profiles, snapshots, backup, export and import | platform |
| `src/lib/nlp/` | `finnish-analyzer.ts`, answer checking, spoken rules, comparison | platform |
| `src/lib/ai/`, `src/lib/audio/` | capture and enrichment; voices and cache | platform |
| `src/server/`, `src/start.ts` | server functions, request guard, sign-in, link fetching | platform |
| `src/lib/shared/` | types and Zod schemas used by more than one owner | platform |
| `scripts/`, `specs/`, `package.json` | content tools, checks, requirements | platform |
| `curriculum/chapters/`, the Finnish folders of `curriculum/packs/` | the Finnish course as it is written, in a compact text format | finnish |
| the English folders of `curriculum/packs/` | precision, idioms, swaps, rare finds, slang | english |
| `src/lib/finnish/` | pure logic of the Finnish exercises, from Phase 7.3 | finnish |
| `src/pictures/` | teaching pictures as SVG, with `pictures.json` (word, group, description). Drawn by the code in `docs/phase-7/source/` | ui |
| `src/styles/`, `src/components/`, `src/routes/`, `DESIGN.md` | interface. The routes `audio`, `export`, `import-help` and `health` are platform's | ui |
| `src/content/` | the course as JSON, made by `pnpm content:compose`, with the manifest, confusion sets and exceptions | main session |
| `CLAUDE.md`, `AGENTS.md`, `.claude/`, configuration, `docs/` | | main session |

The exact scopes are in `.claude/ownership.json`. Older documents name the agents of Phases 1 to 6.

`src/lib/srs` imports nothing from the database, server or interface. `src/components` imports only from `src/lib/shared` and server function references. ESLint import rules enforce both.

## 3. Data model

SQLite through Drizzle. Times are UTC milliseconds. Ids are UUIDv7 text. JSON columns are validated with Zod on every read and write.

| Table | Purpose and main columns |
|---|---|
| `collections` | Chapters and decks alike: `kind`, `track`, `domain`, `title`, `cefr`, `position`, `body` JSON (`ChapterBody`, or a pack's `intro`), `origin` (supplied, user), `content_key`, `content_hash`, `started_at`, `edited_at` |
| `notes` | One thing to learn: `track`, `kind` (word, phrase, sentence, concept), `lemma`, `pos`, `cefr`, `data` JSON, `origin`, `source`, `licence`, `review_status`, `author_doubt`, `doubt_note`, `content_key`, `content_hash`, `pending_update` JSON (a newer supplied version of an edited item), `edited_at`, `deleted_at` |
| `collection_notes` | Many to many, with `position` |
| `cards` | One way to test a note: `note_id`, `mode`, `prompt` JSON, `answer` JSON (`accept`, `reject`, `lemma`, `features`), `suspended_at`, `leech_at`, `misses`, `reformulated_at`, `success_days` and `first_rating` (worked out from the log at every grade and undo), `version`, `deleted_at`, and the scheduler state below |
| `review_logs` | `card_id`, `session_id`, `attempt_id` unique, `rating`, `slip`, the complete state before the review with `misses` and `leech_at`, `reviewed_at`, `study_day`, `duration_ms`, `answer_text`, `weights_id`, `settings` JSON, `rolled_back_at` |
| `sessions` | `kind`, `confusion_set_id` (a contrast drill), `study_day`, `queue` JSON, `position`, `started_at`, `last_active_at`, `pinned_card_id` (the card an undo brought back), `ended_at`; an interrupted session can be resumed |
| `remediations` | `review_log_id`, `cause` (slip, gap), `error_kind`, `retry_text`, `retry_ok`, `skipped` |
| `confusion_sets`, `confusion_members` | What is mixed with what |
| `weight_sets` | `model`, `weights`, metrics before and after, `active` |
| `study_epochs` | `started_at`, `ended_at` (null for the one that is open), `reason`, `pre_reset_snapshot_id`, weights and retention at the time. `review_logs.epoch_id` points here |
| `captures` | Raw text, link, recognised kind, status, draft result. Keeps typed text safe if enrichment fails |
| `audio_assets` | `hash`, `provider`, `voice`, `rate`, `bytes`, `created_at` |
| `settings` | `key`, `value` JSON |
| `search_words`, `search_parts` | FTS5 indexes, section 7 |

Scheduler state on `cards`, one column for each field ts-fsrs returns: `state`, `schedule_status`, `stability`, `stability_fast`, `difficulty`, `due_at`, `last_review_at`, `reps`, `lapses`, `scheduled_days`, `learning_step`. *Measured:* ts-fsrs rejects ISO strings where it expects dates ("Expected valid Date fields"), so one mapper turns rows into cards and back, and is the only place that does.

Guards for the review history:

- A trigger refuses `DELETE` on `review_logs`, and any `UPDATE` except setting or clearing `rolled_back_at`. A second one refuses a change of `epoch_id`.
- A `BEFORE INSERT` trigger refuses an `id` or `attempt_id` that exists. *Measured:* without it, `INSERT OR REPLACE` gets past the others.
- After every migration and restore, the app checks that all triggers are there and that no log rows have gone, and otherwise refuses to start. *Measured:* rebuilding a table, as SQLite migrations often do, drops its triggers.
- `attempt_id` is unique, so a grade sent twice counts once. It is checked before `version`, so a retry gets the first result back.
- A grade carries the card's `version`. If another tab has changed the card since, it is refused and the card reloaded. An undo names the attempt it takes back: repeating it changes nothing, and it is refused if that attempt is no longer the session's newest grade. Replaying the history raises `version` too.
- All writes go through one queue in the process, with `createClient({ timeout: 5000 })`. *Measured:* the default wait is 0, so a second write during a transaction fails at once. Nothing relies on a `PRAGMA` set for one connection. A grade that fails stays on screen and is sent again.
- Notes and cards are marked deleted, not removed, so their logs still have an owner.

**Backup:** `VACUUM INTO` a temporary name, open the copy, check it as REQ-020 says, then rename it. Never copy the file directly. *Measured:* a plain copy of a live database held 1 of 501 rows and still passed the integrity check.

**Profiles.** `profiles.json` names the profile in use and, for each profile, its generation and file. It is replaced by writing a temporary file and renaming it, so it is either the old one or the new one. A new generation is complete and checked before `profiles.json` names it, so a missing file always means that something went wrong. Everything that touches "the database" takes a `Whose` (`src/db/backup.server.ts`), which a `Db` is.

**Snapshots** (`src/db/snapshots.server.ts`) are for going back, and backups are for repair. A backup is what `pnpm restore` puts in place and is never missing for a day of study. A snapshot has a label, a checksum and a preview. Both are made with `VACUUM INTO`. The day's snapshot is made right after the day's backup, when the database is opened or before the first write after 04:00. The one before a migration belongs to the class `safety`, because the daily class keeps one a day.

**Recovery preview** copies the snapshot, which is a closed file, to `.scratch/<session>/preview.db`, migrates that copy if it is older, and opens it with `query_only`. `withDb` and the export hand out this copy while it is open.

**Memory reset** changes cards, never logs: it closes the epoch, opens the next, and sets the scheduler columns back.

**Restore:** back up the current state, close every connection, move the profile's database file (`vire.db` or `profiles/<id>/gen-NNNN.db`), its `-wal` and its `-shm` aside together, put the copy in place, migrate, check, reopen. *Measured:* with the old `-wal` file left behind, the restore had no effect and gave no error.

**Resuming a session** drops cards that have since been graded, suspended or deleted, or are not due. After the study day ends, the old session is closed once it has been idle for 60 minutes, and a new queue is built.

**Supplied content** is written in `curriculum/` (format in `docs/content-guide.md`) and turned into JSON by `scripts/compose-content.ts`, which takes the grammar of each answer from the analyser. A fifth of the text to write and to read means fewer mistakes and a second reading that covers everything. `content:check` fails if the two differ. The app loads only the JSON in `src/content`: one file per chapter and per pack, the manifest and the confusion sets. The format is `src/lib/shared/content.ts`, and `readContent` is the only reader. `pnpm build` copies the folder beside the server, as it does the migrations. When the database opens, the sync compares each item's hash with the stored one and, in one transaction:

- adds what is new;
- replaces an item the user has not edited, matching its cards by mode and place, so that schedules and logs stay with the card;
- keeps an edited item, and stores the new version in `pending_update`;
- never deletes: an item that is no longer supplied stays, and a card that is no longer supplied is suspended if it has been reviewed, and otherwise marked deleted.

Only modes in `STUDY_MODES` reach a queue or a count.

## 4. Scheduling

```ts
DefaultScheduler({
  version: 'FSRS-7', desiredRetention, weights,
  enableShortTerm: true, learningSteps: ['1m', '10m'], relearningSteps: ['10m'], graduatingInterval: 1,
  allowModelOverride: false,   // D3
  enableFuzz: true,            // seeded with cardId + reps
  maximumInterval: 365,        // D4
})
```

`src/lib/srs/scheduler.ts` wraps this as `preview(card, now)`, `review(card, grade, now)`, `rollback(card, log)` and `s90(card)`.

What was *measured* with default weights:

| Grades | raw `stability` | `stabilityFast` | `S90` | Next interval, override on | Next interval, override off |
|---|---|---|---|---|---|
| Good | 3.92 | 3.14 | 4.8 d | 4.8 d | 10 min |
| Good, Good | 10.94 | 175 | 26.2 d | 26.2 d | 10.1 d |
| Good, Good, Good | 30.59 | 602 | 92.4 d | 92.4 d | 42.6 d |
| Again, Good, Good | 0.90 | 35.7 | 0.18 d | 1 d | 1 d |

(The first four columns are with the override on. The last column was measured with steps of 1 and 10 minutes.)

With those two steps, a card graded Good twice in its first session would not return for 10 days, too long for something just learned. With the default weights the wrapper therefore limits the first gap to 1 day after Good and 4 after Easy (REQ-6201), and each later one to 5 times the days waited after Good, 7 after Easy and 2.5 after Hard (REQ-001). Good every time gives 10 minutes, then 1, 5, 25 and 125 days; without the second limit it was 1, 23, 83 and 265. The limits change the due date only, so the memory state stays what FSRS worked out. The load simulation uses the same limits. `rollback()` returned exactly the previous card, and fuzz gave the same result for the same card id every time.

**Building the queue** (pure function of cards, settings and time):

1. Take cards that are due (as defined in requirements.md: review cards count for the whole study day) and neither suspended nor deleted.
2. Drop every card whose note has another card graded this study day, going by log rows that are not rolled back.
3. Split the rest into Acquisition and Settled. Across both, keep one card per note: the one with the lowest predicted recall.
4. Add new cards from started collections up to the daily limits, unless the backlog is larger than two days' usual load. The backlog is the cards due before today; the usual load is the average over days with reviews in the last 14, and at least 20. The rule of one card per note applies here too.
5. Acquisition and new cards come first, in blocks of up to 8 from one chapter. Settled cards follow, mixed, lowest predicted recall first.
6. Contrast drills are offered separately, as REQ-005 describes.

**Leech:** `misses >= (reformulated_at ? 3 : 5) && s90 < 21`. Reformulating sets `misses` to 0. The rule is ours, since the brief's condition also looks at stability.

**Simulating the load** runs in the server itself: 55 ms for 10,000 cards (*measured*).

**Optimising** runs in a worker thread. Logs are sorted by time and split at 80%. Weights are fitted on the earlier part, and `FSRSBinding(w).evaluate()` scores both the current and the fitted weights on the later part. *Measured* on 480 synthetic reviews: held-out log loss 0.703 before and 0.588 after, in about half a second. If accepted, weights are fitted once more on everything, and each card's state is rebuilt from its log.

## 5. Checking Finnish

Voikko runs in the server at study time. It is 4 MB, comes inside the npm package, starts in 64 ms and does 5,000 analyses in 0.36 s (*measured*).

`checkAnswer(card, typed)` goes through these steps in order:

1. Normalise to NFC, trim, lower-case, drop final punctuation, turn runs of spaces into one, and treat `’` as `'`.
2. In `reject`: not accepted, with that entry's own explanation.
3. In `accept`: accepted.
4. For standard forms: accepted if one analysis has the card's lemma **and** all its features.
5. For spoken forms: accepted if a curated rule derives it from an accepted form.
6. Otherwise not accepted, and `compare()` names the difference.

Being a valid word proves little. *Measured:* Voikko accepts `ovia` and `mettä` (as the partitive of `mesi`), and reads `tavaan` as the first person of `tavata`. Hence the features in step 4 and the list in step 2.

Voikko analyses but cannot produce forms. UralicNLP can, but its Finnish model is a 144 MB download, uses about 270 MB of memory, is GPL, and offers forms that are not modern standard Finnish (`kaunsta`, `osoittehessa`, `pöytäin`). So UralicNLP is a **development tool** for `content:check`, as a second opinion on written forms. It is not part of the app, and its output is never used as an answer key unread.

## 6. Capture

`recognise → find duplicates → enrich → check → draft → user accepts → save`

- **Recognise** and **find duplicates** are local. Duplicates are found by exact text, by lemma, and by trigram similarity.
- **Enrich** is one call: `generateText` with `Output.object({ schema })`, and no tools. There is a root `z.object` schema for each kind of input. `instructions` holds only our text. The captured text goes in the user message as a JSON string inside a marked block.
- **Check** runs Finnish forms through section 5, caps lengths and removes control characters.
- **Draft** is stored in `captures`, and nothing reaches `notes` until the user accepts. One capture can give several notes. All that are kept are saved together, in one transaction, and accepting again returns the same notes.

What an attack in pasted text can achieve is bad card text in a draft. It cannot reach tools, files, keys or other notes.

**Fetching links:** resolve the host, refuse private, loopback, link-local and reserved addresses for IPv4 and IPv6, connect to the address that was checked, repeat for each redirect (at most 3), and accept only text types, up to 2 MB after decompression in 10 seconds, on ports 80 and 443 only.

## 7. Search

Two FTS5 tables, because one cannot do both jobs (*measured*):

- `search_words`: `unicode61 remove_diacritics 0`, with prefix search. The usual setting folds `ä` into `a`, which are different letters in Finnish. If nothing is found, the search repeats with folding and says so.
- `search_parts`: `trigram`, which finds `turbiini` inside a long compound where word search does not.

User text is always quoted as a string before it goes into `MATCH`. Triggers on `notes` keep the indexes current. Beside the word they hold its gloss, forms and examples and, since migration `0006`, the nuance, the neutral word, the region, the rudeness and the currency. The word itself comes first in the results, then what means it, then what only mentions it.

## 8. Audio

`speak(text, lang, rate, region)` hashes provider, voice, rate and text with SHA-256 and looks for `audio/<first two characters>/<hash>.<ext>`. The browser asks for `/audio/<hash>`, and the server accepts only 64 hexadecimal characters, so no text from outside ever becomes part of a path.

If there is no saved file, the first available voice makes one:

| Order | Voice | Needs | Notes |
|---|---|---|---|
| 1 | Azure Neural: Noora, Harri, Selma; Sonia (en-GB), Jenny (en-US), Natasha (en-AU) | key | Slow speed through SSML `prosody rate`. The free tier is 0.5M characters a month |
| 1b | ElevenLabs `eleven_flash_v2_5` | its key, and no Azure key | |
| 2 | Piper `fi_FI-harri-medium` | installed by the user | Run as a separate program, because it is GPL. Text goes through standard input, never through a shell |
| 3 | macOS voices through `say`: Satu; Daniel (en-GB), Samantha (en-US), Karen (en-AU) | nothing | *Measured:* writes AAC files offline at both speeds |
| 4 | The browser's voice | nothing | Not saved, and labelled as such |

Voice 3 is an addition to the brief. It gives offline sound from the first minute, before any key or installation.

For every local voice: a fixed argument list with no shell, text through standard input only, voice and rate from a fixed list, a length limit and a time limit. *Measured:* text that begins with `-o`, given to `say` as an argument, writes to a file of the text's choosing. `say` also obeys `[[slnc 5000]]` and `<break time="20s"/>` in the text it reads, even from standard input, so square brackets, angle brackets and backslashes are removed before any voice. Text for Azure is escaped as XML. A recording is written under a temporary name and renamed when complete.

An English item is read in the accent of its `region`: American in en-US, Australian in en-AU, and British, global or unstated in en-GB (`localeOf` in `src/lib/shared/audio.ts`). A Mac without that accent uses another English voice, and never a Finnish one. ElevenLabs has one voice for all. The accent is part of the voice's name, so of the hash.

`scripts/audio-audition.ts` makes 30 test clips to listen to, in a temporary folder, before the course gets more sound.

Spoken Finnish is always synthesised from the spoken spelling. OpenAI voices are not supported. The terms of Azure and ElevenLabs on keeping generated audio could not be confirmed, so read them before you add a key.

## 9. Server and security

TanStack Start 1.x with Nitro. *Measured* on a throwaway production build:

| Check | Result | Consequence |
|---|---|---|
| `HOST=127.0.0.1` | Listens on loopback only; refused through the LAN address | `pnpm start` sets it, and a test checks it |
| Server function called from another origin | 403 | Built-in protection works |
| Same call with a forged `Host` that matches its `Origin` | **Passes the origin check** | A hostile page could reach the app by DNS rebinding |
| Server route with a foreign `Origin` | **200** | Built-in protection does not cover routes |
| Server code or key in the client files | None found | `*.server.ts` works; the build test looks for it every time |
| Voikko after bundling | **Fails: WASM file not found** | Fixed with `nitro({ traceDeps: ['@yongsk0066/voikko*'] })`, which copies the whole package |

So one request guard in `src/start.ts` runs before every page, function and route. Only static files and the framework's own redirect of an address with `//` come before it, and neither holds data. It refuses any `Host` other than `127.0.0.1:<port>` or `localhost:<port>`, any foreign `Origin`, and any `Sec-Fetch-Site` other than `same-origin` or `none`, so other local apps on different ports are kept out too. Everything that changes data uses POST, except that reading a session closes one whose day is over. A POST that announces more than 450 MB is refused at once. One without a length is counted while it is read, after the gate, so that who has not signed in has no body read (R7.1.1). Adding `start.ts` switches off the automatic CSRF middleware, so it is registered there explicitly.

The guard does not cover Vite's own endpoints, so `pnpm dev` sets `server.host` to `127.0.0.1` with `strictPort`, and leaves `allowedHosts` and `cors` at their strict defaults.

**From another device (REQ-028).** A proxy on the same machine, meant to be Tailscale Serve, ends the HTTPS connection and passes requests to loopback. `src/server/access.server.ts` keeps `access.json` in the data folder: the outside address, the hash of the password and the hashes of the sessions. It is looked at again whenever the file changes, so the command works while the app runs. The gate runs in `src/start.ts` right after the request guard and before anything reads a body. Only the sign-in form is read before signing in, up to 4 KB. The sign-in page is plain HTML with no script but the theme's, and works without the app's code. The cookie is `HttpOnly`, `SameSite=Strict` and, over HTTPS, `Secure` with the `__Host-` prefix. Tailscale's own identity headers are not used: the password holds for any proxy. A token begins with the kind of address it was made for. Wrong passwords are counted by a clock read when the guess is looked at, not when the request arrived, since a sender can hold a request back.

**Content security policy:** `default-src 'self'`, scripts only with a nonce made for each request (Start's own scripts and the theme script), `connect-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`. Never `unsafe-inline` for scripts.

Also: `pnpm dev`, `demo` and `start` load `.env` (names in `.env.example`), and keys are read only in `*.server.ts`; notes rendered as text or through a Markdown renderer with HTML and remote images turned off and only `http`, `https` and in-app links; import files limited in size and read as data; logs hold an error's name, status and provider, never the error object, which can contain captured text.

## 10. Tests

| Level | Tool | Covers |
|---|---|---|
| Unit and property | Vitest | scheduling, queue, answer checking, schemas, comparison |
| Integration | Vitest with a temporary database file | transactions, triggers, migrations, restore, request guard |
| Content | `pnpm content:check` | every written form, schema, references, licences |
| End to end | Playwright, on the production build with a temporary data folder | the six journeys, offline, keyboard |
| Accessibility | axe, plus key sequences, 320px and 200% zoom | REQ-025 |
| Static | `pnpm audit:ui` | S01 to S13 |

No test calls a paid service. Time is always passed in or faked.

## 11. Versions

Exact versions, checked against npm on 2026-12-23.

| Package | Version | Note |
|---|---|---|
| Node | 24 LTS (24.24.0) | Your installed 25.8.1 is past its end of life and outside Vitest's supported range. pnpm fetches 24 for this project only, through `devEngines.runtime`; your own Node stays |
| pnpm | 12.30.1 | Installed for this user in `~/.local`. Its rule against packages under a day old stays on, so pins may trail npm by a version |
| `@tanstack/react-start`, `react-router`, `react-query` | 1.170.1, 1.171.0, 5.108.9 | |
| `nitro` | 3.0.261221-rc | npm's `latest`, but a release candidate |
| `react`, `vite`, `@vitejs/plugin-react` | 19.3.1, 8.4.5, 6.3.1 | |
| `typescript`, `typescript-eslint`, `eslint` | **6.0.3**, 8.77.0, 10.17.0 | TypeScript 7 is not yet supported by typescript-eslint |
| `eslint-plugin-jsx-a11y-x` | 0.2.1 | The original does not support ESLint 10 |
| `drizzle-orm`, `drizzle-kit`, `@libsql/client` | 0.45.4, 0.31.11, 0.18.0 | 1.0 is still a release candidate |
| `ts-fsrs`, `@open-spaced-repetition/binding` | 6.0.1, 0.6.3 | The second is a public beta |
| `ai`, `@ai-sdk/anthropic`, `openai`, `google` | 7.1.18, 4.0.127, 4.0.143, 4.0.148 | |
| `zod` | 4.6.7 | |
| `tailwindcss`, `@tailwindcss/vite` | 4.3.5 | |
| `@yongsk0066/voikko`; `uralicnlp` (development) | 0.4.0; 1.0.2 | |
| `vitest`, `@playwright/test`, `@axe-core/playwright` | 5.1.2, 1.66.1, 4.14.1 | |

## 12. Decisions

| Id | Decision | Why | Differs from the brief |
|---|---|---|---|
| D1 | `S90` replaces "stability" in every rule given in days | Raw FSRS-7 stability is not days to 90% recall | Yes, in wording |
| D2 | Leech rule is our own; the ts-fsrs leech middleware is not used | The middleware counts lapses only and suspends the card by itself, but REQ-008 also looks at stability and lets the user choose | Yes |
| D3 | `allowModelOverride: false`, with steps of 1 minute, 10 minutes and 1 day | With the override on, a new card graded Good skips its steps and returns in 5 days. New grammar needs a second try the same day and another the next. Cost: a few more early reviews | Setting not mentioned |
| D4 | Longest interval 365 days | At 0.75 retention, the third interval is otherwise 6,521 days | Added |
| D5 | Voikko at run time, UralicNLP only for content checks | 4 MB and offline, against a 144 MB download; section 5 | Brief allows either |
| D6 | `@libsql/client` on a local file | Same speed here, and keeps a hosted copy possible later. Hosted sync itself is not built | No |
| D7 | TypeScript 6.0.3 and Node 24 | Section 11 | No |
| D8 | Installable through a web manifest, with no service worker | The server is on the same machine, so there is nothing to be offline from. The usual plugin also fails with Start's production build | Yes, the brief says PWA |
| D9 | Replaced by D17 on 2026-12-24. Was: version 1 is used on the Mac only | A phone needs the server opened to the network, with a login and encryption. That is a feature of its own, not a setting | Clarifies |
| D10 | CEFR levels on words are our estimates, helped by word frequency (Leipzig corpora, CC BY 4.0) | The Kotus list has headword, homonym, word class and inflection type only. No open Finnish CEFR list was found | Yes |
| D11 | English glosses are written by us, not taken from Wiktionary | Avoids share-alike terms on the content | No |
| D12 | Enrichment uses a low-cost model, and grammar packs a mid-tier one. Defaults: `claude-haiku-5-5` and `claude-sonnet-5-6`, both changeable in `.env` | Grammar explanations are where a weak model does most harm | No |
| D13 | Version 1 imports Anki decks as text, not `.apkg` | An `.apkg` is an archive with someone else's database inside. Anki exports any deck as text | Yes |
| D14 | A contrast drill is a session with `confusion_set_id` set, not a new `kind` | The CHECK on `kind` could only be changed by rebuilding the table the history points to | No |
| D15 | A wrong typed answer saves Again at once and opens the drawer, which also offers "My answer was right". That takes the grade back and lets the user grade | The course has not been read by a native speaker, so a faulty answer key must not count against the learner. Using it is visible in the log as a rolled-back row | Added |
| D16 | Exports are downloads from `/export/<format>`, not server function results | A full history can be tens of megabytes | No |

**Corrections to the grammar in the brief,** applied in the content:

- `missä: onnistaa` becomes `onnistua` (`onnistua kokeessa`). `onnistaa` is a different, impersonal verb.
- `unohtaa` takes the illative only for leaving something somewhere (`unohdin avaimet autoon`). Otherwise it takes an object or an infinitive.
- `väsyä` takes the illative for being fed up with something, and the elative for the cause of tiredness.
- The bare total object goes with the first and second person imperative. The third person keeps `-n` (`syököön omenan`).
- Chapters use the names of the reference grammar (VISK): A, E and MA infinitives. "First to fifth infinitive" appear as older names.
- `nuari`, `rotvalli` and `nysse` had no reliable source, so they stay `needs-review` until one is found.
| D17 | A phone reaches the app on the Mac through Tailscale Serve, with a password on top (REQ-028). The app is not put on a hosting service | The user wants it free. *Read on the providers' own pages on 2026-12-24:* Render and Koyeb keep no disk on their free plans, Railway's free credit does not cover a server that is always on, Google needs a billing account, and Oracle may take back idle machines. The data stays in one place, and the server goes on listening on loopback only. Cost: the Mac must be on and awake | Adds |
| D18 | Phase 6.5 design-system reconciliation: unify ruled list rows on Section 5 (`< 640px` stacked with 12px gap, `>= 640px` right-aligned), tighten drawer/wizard motion to 180ms with `cubic-bezier(0.23, 1, 0.32, 1)`, sanction `terracotta` for `role="alert"` error messages, document `[` and `Cmd/Ctrl+S`, and enforce integer 4px spacing via `audit-ui` rule S14 | Removes the Section 3 vs Section 5 layout contradiction, keeps motion crisp under 200ms, aligns `DESIGN.md` with accessible alert contrast (`>= 5.12:1`), and prevents sub-grid half-steps | Refines `DESIGN.md` |
| D19 | An item names its picture in `detail.picture`, which is absent when there is none. The SVG is loaded as text when its card comes up and put into the page | An `<img>` cannot use the theme's colour tokens. Leaving the field out keeps the hash of every other item, so a content update touches only items that gained a picture. Loading with the card, before the reveal, keeps the reveal instant. The files are ours and `content:check` allows only plain shapes in them, so putting them into the page is safe | Adds |
| D20 | The fields of English items (region, rudeness, currency, tier and so on) are optional keys in `detail`, with fixed values where a filter or a voice depends on them. A leftover word such as *informal; British* stays in `register` for the reader | No migration of data, and the hash of every other item stays the same. Fixed values can be filtered, and free text cannot | Adds |
| D21 | Migration `0006` replaces the two triggers that fill the search indexes and fills the indexes again | The indexes are derived data. The triggers that guard the reviews are not touched, and a test compares notes, cards and logs before and after | Adds |
| D22 | Who has read an item stands in `curriculum/reading-log.txt`, and `review_status` follows from it. "Not read yet" is `needs-review` without `author_doubt`; a reading by a person is `detail.readBy`, absent otherwise (R7.2.4) | A third status would mean rebuilding `notes`, because its CHECK names two. An absent field keeps the hash of every other item. A change of reading alone is told from a new version by hashing the item with the other status | Added |
| D23 | A conversation is an `upgrade` card with `prompt.turns`, and the item holds all of it in `detail.dialogue` (REQ-034) | It works as mode 6 does: many right answers, nothing checked, the learner grades. A mode of its own would mean rebuilding `cards`, because its CHECK names the six. Absent fields keep the hash of every other item | Added |
| D24 | Exercises (REQ-035) are optional keys of a section in the chapter's `body`, with a name of their own, and `checkExercise` finds one by that name. The section lists its items; the items do not name their section | No migration, and no new mode, which would mean rebuilding `cards`. Absent keys keep the hash of the other 64 chapters. A mark on the item would give everyone who has edited it a "newer version" that changes nothing they see | Added |
| D25 | The builder hears its keys itself, with `onKeyDown` on its own box, and not through the shared keymap. Digits are used up there even when they place nothing | The object chapter has the decision tree on the same page, which hears `1` and `2` everywhere. A key that both hear would answer a question the learner is not looking at. The setting that turns single keys off holds here too | Added |
| D26 | `chooseCause` answers a gap in the rule with the section, a new sentence and perhaps a drill (`help`). It is worked out from `review_logs`, `remediations` and the chapter's text, and nothing is stored. A panel left for the rule is kept in the memory of the tab, and comes back only if its grade is still the newest of the same session. The card in it is read again (`getCard`), since it may have been edited, suspended or deleted meanwhile | One request, so nothing new can fail between the cause and the rule. A counter would have to follow undo, slips, epochs and imports; the logs already do. After a reload the panel does not come back, and nothing is lost: the grade and the cause are saved | Added |
| D27 | A listening card whose spoken clip differs from `answer.display` (such as spoken Finnish matched to standard Finnish or English) carries optional `prompt.audio`, absent on every other card (R7.4.2) | No DB migration and zero card hash changes on existing listening cards. `Listen.tsx` plays `prompt.audio ?? answer.display` without rendering `prompt.audio` before reveal (REQ-006); `Answer.tsx` shows what was heard after reveal, and `sayTarget` replays it | Added |
| D28 | Phase 8 dual-lane scoped practice, quick bury, and decluttered sub-tabbed views: extend `sessions` additively (`collection_id`, `practice_mode` `'scheduled' \| 'cram'`, `section_index`, `max_new`), add `cards.buried_until_day`, and store non-FSRS cram/audio attempts in a separate append-only `practice_logs` table with its own triggers. Declutter `/settings` into 4 URL-synced underline tabs (at most one Save bar per tab), split `/words` and `/decks` into `Packs` and `All` underline tabs, make `/finnish` domains and `/decks` category groups collapsible, and fold secondary Decks filters behind `"More filters"` | Keeps `sessions.kind` CHECK (`'study'`) and `review_logs` triggers untouched with zero table rebuilds, guarantees Cram and hands-free audio drills never contaminate FSRS-7 card states or `review_logs`, lets learners practise a single chapter, pack, or weak rule directly, and cuts mobile scroll depth while preserving all 21 custom user choices (`DESIGN.md`) | Added |
| D29 | Each sound on a card stands beside the text it says, and `soundPlaces` decides which (`src/components/review/say.ts`). Finnish has the language sign in the rail and the bottom bar, in place of the letters FI | The user asked for both. One row of sounds under the question did not show which text each one said. `A` still starts with the same sound as before: `sayTarget` decides it | Changed |

## 13. Known risks

| Risk | What we do |
|---|---|
| Generated Finnish is grammatical but unnatural | Second reader, `needs-review`, a sample for you before the bulk is written, marking during study. Not fully solved without a native speaker |
| The optimiser is a beta | Exact version, held-out comparison, backup first. The app works without it |
| Voikko's package is young, with one maintainer | Behind our own interface. Listed answers work without it |
| Nitro is a release candidate | Exact version. The build test covers loopback, WASM and client files |
| The first weeks use average weights | Expected. The calibration figure shows how far off they are |
| Reviews pile up from two tracks at once | Daily limits, and new cards stop during a backlog |
| A cloud voice forbids keeping recordings | Local voices need no permission. Saved files can be deleted per provider |
