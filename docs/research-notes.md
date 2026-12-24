# Vire research notes (2026-12-23)

**Source marks:** **[P]** primary (package source or official page, read today; web pages were read through a summarising fetch tool, so check quoted wording before relying on it). **[S]** second-hand (search summary or third party). **[U]** unverified.
`PKG` = `/private/tmp/claude-501/s/079061615272/scratchpad/pkgs` (session scratch, may be cleared). Versions not restated here are the orchestrator's "npm registry 2026-12-23" list. No library code was run for these notes.

## Brief corrections

Only an excerpt of the brief was available, plus the orchestrator's questions.

| Brief says / assumes | What is true | Do this |
|---|---|---|
| FSRS leech handling comes with ts-fsrs | Leech is opt-in, absent from `DefaultScheduler`, threshold default `0` = off. It sets `scheduleStatus: 'suspended'` [P] | Build with `defineScheduler`; allow `suspended` in the DB; app filters it out |
| Sibling burying / dispersion via FSRS | No such middleware in ts-fsrs 6.0.1 [P] | Implement in Vire's queue |
| (implied) `scheduler.retrievability()` | Not on the v6 `DefaultScheduler` type; use `scheduler.model.forgettingCurve(card, elapsedDays)` [P] | Use the model call |
| Personal optimisation "once sufficient logs accrue" | Binding is public beta; no documented minimum [P] | Vire picks its own gate and compares log loss / RMSE(bins) before adopting weights |
| OpenAI TTS as an option | `tts-1`, `tts-1-hd`, `gpt-4o-mini-tts` shut down **2027-01-06** (14 days); replacement does not serve `/v1/audio/speech` [P] | Do not build on them |
| TypeScript latest | TS 7.1.2 is outside typescript-eslint's peer range | Pin `typescript@~6.0.3` |
| eslint-plugin-jsx-a11y with ESLint 10 | 6.10.2 peers stop at ESLint 9 [P] | Use `eslint-plugin-jsx-a11y-x@0.2.1`, or stay on ESLint 9 |
| Responsive PWA (assumed easy) | `vite-plugin-pwa` does not generate a worker in TanStack Start production builds (issue open July 2026) [P] | Own post-build Workbox step or hand-written worker |
| Kotus list grounds CEFR tiers | It has headword, homonym number, word class, inflection code only. No frequency, CEFR, translations or inflected forms [P] | CEFR tiers must be Vire's own, labelled as estimates |
| Verb types (question range 52-76 / 99-101) | Verbs are 52-78 (77, 78 defective); 99, 100, 101 are special codes [P] | Validate 1-78, 99-101 |
| Potential "-ne-" is a traditional label | VISK still names the mood `potentiaali`; markers ne/le/se/re (§115) [P] | Keep "potential"; show all allomorphs |
| Five infinitives | VISK has three: A-, E-, MA-infinitiivi (§120) [P] | Use VISK names; give I-III as aliases; do not count IV/V |
| 15 cases | Correct (VISK §1221); accusative exists only for personal pronouns and `kuka` (§81) | Keep 15, mark accusative so |
| Total object is genitive-like -n; nominative with imperative/passive/necessive | Confirmed for singular; **3rd-person imperative keeps -n** (§934) [P] | Say "1st/2nd-person imperative" |
| `missä: käydä/onnistaa` | It is **onnistua** + inessive. `onnistaa` is "sinua onnisti" (partitive experiencer) [S] | Replace with `onnistua` |
| `unohtaa` + illative | Only for leaving something somewhere (`unohtaa avaimet autoon`; allative also occurs). Plain forgetting takes an object or A-infinitive [S] | Word the rule that way |
| `väsyä` + illative | Correct for "get fed up with" (§487); `väsyä työstä` (elative) = tired from [P/S] | Teach both |

`altistua` + allative is correct (VISK §487) [P].

## 1. ts-fsrs 6.0.1

Sources: `PKG/ts-fsrs/package/{README.md,CHANGELOG.md,dist/*.d.mts,dist/index.mjs,dist/middlewares-*.mjs}` [P]; https://open-spaced-repetition.github.io/ts-fsrs/llms.txt and `guide/state-transitions.md`, `guide/chrono/date.md`, `guide/middleware/built-in.md`.

```ts
DefaultScheduler(options?): Promise<DefaultScheduler<Version>>   // async
// options (defaults): version 'FSRS-7', weights (preset), enableShortTerm true,
// desiredRetention 0.9, learningSteps ['1m','10m'], relearningSteps ['10m'],
// graduatingInterval 1, allowModelOverride true for FSRS-7, enableFuzz false,
// maximumInterval 36500, clearStatsOnForget true

newCard(options?: { now?: Date; cardId?: string|number })
preview({ card, now? })                 // lazy iterable of { card, revlog, grade }
review({ card, grade, now? })           // { card, revlog }
rollback({ card, revlog })              // card
forget({ card, now? })                  // card only, no revlog
nextInterval(memoryState, desiredRetention, { card, grade, elapsedDays })  // days, policies applied
forward({ history: [{ rating, reviewTime }], initialCard? })
model.nextInterval(memoryState, desiredRetention)
model.forgettingCurve(memoryState, elapsedDays)   // retrievability 0..1
```

- **Card (FSRS-7):** `cardId, state, scheduleStatus, dueAt, lastReviewAt (null when new), stability, stabilityFast, difficulty, reps, lapses, scheduledDays, learningStep`. Names are assembled from schemas and docs; confirm against a real object.
- **Revlog:** pre-review snapshot (`state, scheduleStatus, dueAt, lastReviewAt`, memory state) plus `rating, reviewTime, scheduledDays, learningStep, cardId`. Full list [U].
- Default middleware order: desiredRetention, fuzzing, stats, scheduledDays, learningSteps, maximumInterval, monotonicInterval.
- **Stats:** maintains `reps`, `lapses`; lapse = Again on a Review card; config `clearStatsOnForget`.
- **Leech:** `schedulerLeechMiddleware` from `ts-fsrs/middlewares` (also root). Config `{ leechThreshold }`, default 0 (off); suspends at each positive multiple of the threshold. Register before middleware that writes `scheduleStatus` after `next()`.
- **Custom scheduler:** `defineScheduler({ model: FSRS7Model, chrono: dateChrono }).use(...mw).create({ config })`. `FSRS7Model`, `FSRS7_DEFAULT_WEIGHTS`, `migrateFSRS7Parameters` come from `ts-fsrs/models/fsrs-7`; `dateChrono` from `ts-fsrs`. Config then needs `fractionalDays: true` and every middleware field. It does not auto-migrate weights as `DefaultScheduler` does. Fuzzing also needs `cardId`.
- **Weights:** `weights: readonly number[]` (FSRS-7 has 34).
- **Reschedule:** `import { Reschedule } from 'ts-fsrs/reschedule'`; `new Reschedule(scheduler).replay({ history, initialState? }, { sortHistory? })` → `{ memoryState, memoryStates }`; `.reschedule({ history, initialCard? }, opts)` → `{ results, card }`. Manual ratings are accepted and filtered.
- `FSRS`, `fsrs()`, `createEmptyCard`, `Card`, `ReviewLog` are deprecated and FSRS-6 only. `Rating`/`State` are no longer enums.

**Pin:** 6.0.1, FSRS-7, own `defineScheduler` preset with leech; store every card/revlog field verbatim.

## 2. Optimizer: @open-spaced-repetition/binding 0.6.3

`PKG/_open-spaced-repetition_binding/package/{dist/index.d.ts,README.md}` [P]. Node >=24, public beta.

```ts
computeParameters(trainSet: FSRSBindingItem[], options?: ComputeParametersOptions): Promise<number[]>
evaluateWithTimeSeriesSplits(trainSet, options?): Promise<{ logLoss: number; rmseBins: number }>
// options: modelVersion 'FSRS-6'|'FSRS-7'(default), cardIds?, enableShortTerm (required),
//          enableSchedPenalties?, numRelearningSteps?, trainingConfig?, progress?(cur,total)=>boolean|void, timeout?
convertCsvToFsrsItems(data: Uint8Array|ReadableStream, nextDayStartsAt, timezoneOrOffset, modelVersion?)
convertCsvToFsrsItemsWithCardIds(...) // { items, cardIds }
new FSRSBindingItem([new FSRSBindingReview(rating /*1-4*/, deltaT /*days; first = 0*/)])
new FSRSBinding(params?).evaluate(trainSet, cardIds?)   // also universalMetrics, nextStates
```

- CSV columns: `card_id, review_time` (epoch ms), `review_rating` (1-4), `review_state, review_duration`. https://open-spaced-repetition.github.io/ts-fsrs/guide/optimizer/train-evaluate.md and `packages/binding/src/convert.rs` in the repo [P].
- Items **can** be built without CSV (constructors above). Each item is one review plus all earlier ones for that card.
- No documented minimum; docs say very small runs skip batch training. The binary contains a `NotEnoughData` error string.
- `computeOptimalSteps` does not apply to FSRS-7.
- Vite: add to `optimizeDeps.exclude`; run server-side only.

**Pin:** 0.6.3 exactly; build items from the DB; use `cardIds`.

## 3. AI SDK 7 (ai 7.1.18)

`PKG/ai/package/{src,docs}` [P].

```ts
import { generateText, Output, isStepCount, NoObjectGeneratedError, NoOutputGeneratedError } from 'ai'
const { output } = await generateText({
  model, instructions, prompt,            // `system` is deprecated
  output: Output.object({ schema, name?, description? }),
  stopWhen: isStepCount(n),               // default isStepCount(1); stepCountIs is a deprecated alias
})
```

- Parsed result: `result.output` (a getter).
- Bad JSON or schema mismatch: `generateText` rejects with `NoObjectGeneratedError` (`text, response, usage, cause`). No output (e.g. last step ended in `tool-calls`): reading `.output` throws `NoOutputGeneratedError`. Handle both.
- With tools, the structured output counts as a step.
- System messages inside `messages` are rejected unless `allowSystemInMessages`. Keep web clips in the user prompt, delimited.
- Tests: `MockLanguageModelV4`, `mockValues` from `ai/test`; `doGenerate` returns `{ content:[{type:'text',text}], finishReason:{unified:'stop',raw:undefined}, usage:{inputTokens:{…},outputTokens:{…}}, warnings:[] }` (`docs/03-ai-sdk-core/55-testing.mdx`).
- `generateObject` is deprecated.

**Models** (make configurable):

| Provider | Low cost | Mid | Source |
|---|---|---|---|
| Anthropic | `claude-haiku-5-5` (from $0.10/$0.50 per MTok) | `claude-sonnet-5-6` ($2/$10) | https://platform.claude.com/docs/en/models/overview [P] |
| OpenAI | `gpt-6-luna` ($0.10/$0.50) | `gpt-6.2-sol` ($2/$10); `gpt-6.1-terra` $1/$5 sits between | https://developers.openai.com/api/docs/models [P] |
| Google | `gemini-3.5-flash-lite` | `gemini-3.8-flash` | https://aistudio.google.com/docs/models [P]; structured output per Firebase docs [S] |

Structured output for the GPT-6 ids was not confirmed on the page read. Do not use `gpt-5.4-nano` (retires 2027-04-01) or `gemini-2.5-*`.

## 4. TanStack Start (react-start 1.170.1)

- **Status:** 1.0 stable (announced 2026-10-13 [S]); https://tanstack.com/start/latest/docs/framework/react/overview says it is stable [P]. Uses Vite 8.
- **Setup:** `pnpm create @tanstack/start@latest`; `"type": "module"`; `vite.config.ts` plugins `tanstackStart(), nitro(), viteReact()` (Start before React); `src/router.tsx` exports `getRouter()`; `src/routes/__root.tsx` renders `HeadContent`, `Outlet`, `Scripts`. `/docs/framework/react/build-from-scratch`, `/guide/hosting` [P].
- **Server functions:** `createServerFn({ method: 'GET'|'POST' }).validator(schemaOrFn).handler(...)`. The method is **`.validator()`**; `.inputValidator()` is the old RC name [S]. `/guide/server-functions` [P].
- **CSRF:** installed automatically for server functions when there is no `src/start.ts`. If you add `start.ts`, register `createCsrfMiddleware({ filter: ctx => ctx.handlerType === 'serverFn' })` yourself. Requests with no `Sec-Fetch-Site`/`Origin`/`Referer` are rejected. It does not cover server routes: check origin there.
- **Server-only code:** `**/*.server.*` is denied in the client by default; or `import '@tanstack/react-start/server-only'`. Behaviour default `{ dev: 'mock', build: 'error' }`. `/guide/import-protection` [P].
- **Binary routes (audio):** `createFileRoute('/api/audio/$id')({ server: { handlers: { GET: async () => new Response(bytes, { headers }) } } })`. `/guide/server-routes` [P].
- **Production:** `vite build`, then `HOST=127.0.0.1 PORT=3000 node .output/server/index.mjs` (`NITRO_HOST`/`NITRO_PORT` also work; https://nitro.build/deploy/runtimes/node [P]). Set the host explicitly. npm `latest` for `nitro` is `3.0.261221-rc` (node >=22.22), so pin it exactly. Binding check after first build: [U].
- **PWA:** https://github.com/TanStack/router/issues/4988 open [P]. `vite-plugin-pwa` 2.0.0 release notes do not mention the fix. Community routes: post-build `workbox-build`/`injectManifest` over `.output/public`, or SPA mode with `closeBundleOrder:'pre'`.

**Pin:** exact versions of react-start, react-router, nitro; small hand-controlled service worker after build.

## 5. Drizzle

- **Pin `drizzle-orm@0.45.4` + `drizzle-kit@0.31.11`**; 1.0 is still rc (different API and migration layout).
- Drivers: `drizzle-orm/libsql` and `drizzle-orm/better-sqlite3`. **Recommendation:** `@libsql/client` 0.18.0 (local file, no native rebuild on Node upgrades). The orchestrator's FTS5 test should decide this.
- **FTS5:** no virtual-table builder in `sqlite-core` [P]. Use `drizzle-kit generate --custom --name=fts` (https://orm.drizzle.team/docs/kit-custom-migrations) with `CREATE VIRTUAL TABLE ... USING fts5` and triggers. Never declare the FTS table as `sqliteTable`; avoid `drizzle-kit push` [S].
- **Separate statements with `--> statement-breakpoint`**; the migrator splits only on that (`PKG/drizzle-orm/package/migrator.js`), so trigger bodies stay whole.
- **Check constraints:** `check('name', sql\`...\`)` in the table's extra config (`sqlite-core/checks.d.ts`) [P].
- **Migrate at startup:** `await migrate(db, { migrationsFolder })` from `drizzle-orm/libsql/migrator` (sync from `.../better-sqlite3/migrator`). Needs `meta/_journal.json`; ship the folder with the build and resolve its path absolutely. Order is by journal timestamp (only newer than the last applied run).

## 6. TypeScript and lint

- typescript-eslint 8.77.0 peers `<6.1.0`; TS 7 support is unfinished (https://github.com/typescript-eslint/typescript-eslint/issues/10940, latest comment 2026-09-29) [P].
- **Pin `typescript@~6.0.3`** (6.0.3 is the newest 6.0 on npm). A dual install (`@typescript/typescript6` alias + TS 7) has user-reported crashes; not worth it.
- **A11y lint:** `eslint-plugin-jsx-a11y-x@0.2.1` peers `^9 || ^10` (npm registry) but is young (0.x). `eslint-plugin-react-hooks@7.1.1` supports ESLint 10. axe in Playwright remains the real gate.

## 7. Tailwind v4

- `@theme { --color-*: initial; --color-ink: …; }` removes all default colour utilities and variables. https://tailwindcss.com/docs/theme, `/docs/colors` [P].
- `bg-transparent`, `bg-current`, `bg-inherit` are plain CSS keyword utilities, not theme colours, so they survive the reset (`/docs/background-color`) [P]; same pattern for `text-`/`border-` [U]. `white`/`black` do not survive.
- `@theme` (not inline): utilities emit `var(--color-canvas)`, so `[data-theme="dark"] { --color-canvas: … }` placed **outside** `@theme` overrides them. Inference from the docs' description; verify in the first build.
- `@theme inline`: the utility carries the value itself. A literal value cannot be overridden through `--color-canvas`. With `@theme inline { --color-canvas: var(--canvas) }`, override `--canvas`, not `--color-canvas`.
- `@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));` (`/docs/dark-mode`) [P].

**Pin:** plain `@theme` with real values, override the same names under `[data-theme="dark"]`.

## 8. TTS

**Azure** (recommended cloud voice)
- Finnish [P]: `fi-FI-SelmaNeural` (F), `fi-FI-NooraNeural` (F), `fi-FI-HarriNeural` (M); also HD `fi-FI-Harper:MAI-Voice-2.1[-Flash]`, `fi-FI-Grant:MAI-Voice-2.1[-Flash]`, and `fi-FI-Selma:DragonLatestNeural`. Confirm with `GET …/tts/cognitiveservices/voices/list`. https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=tts
- English [P, 2026-12-24]: `en-GB-SoniaNeural`, `en-US-JennyNeural`, `en-AU-NatashaNeural` (all F, standard neural), on the same page.
- REST: `POST https://{region}.tts.speech.microsoft.com/cognitiveservices/v1`; headers `Ocp-Apim-Subscription-Key` (or Bearer), `Content-Type: application/ssml+xml`, `X-Microsoft-OutputFormat`, `User-Agent` (generic app name). Formats include `audio-24khz-48kbitrate-mono-mp3`, `ogg-24khz-16bit-mono-opus`, `riff-24khz-16bit-mono-pcm`. Max 10 min audio. `…/rest-text-to-speech` [P].
- `<prosody rate="…">`: multiplier or percentage, within 0.5-2x. `…/speech-synthesis-markup-voice` [P].
- Free F0: 0.5M neural characters/month [P] https://azure.microsoft.com/en-us/pricing/details/speech/. Paid about $15-16 per 1M [S].
- Caching terms: Product Terms not read [U]. Real-time API stores no audio [S].

**ElevenLabs** (https://elevenlabs.io/docs/overview/models) [P]. All three names in the brief exist, all with Finnish: `eleven_v4` (100,000 chars), `eleven_v4_turbo` (limit not stated), `eleven_flash_v2_5` (40,000). Also `eleven_v3` (5,000), `eleven_multilingual_v2` (10,000). `eleven_turbo_*` deprecated. Caching rights [U].

**Piper** (offline)
- Maintained: https://github.com/OHF-Voice/piper1-gpl; `piper-tts` 1.9.2, **GPL-3.0-or-later**, Python >=3.9, wheel `…cp39-abi3-macosx_11_0_arm64.whl` (https://pypi.org/pypi/piper-tts/json) [P].
- Voices `fi_FI-harri-low` (16 kHz) and `fi_FI-harri-medium` (22.05 kHz); CC0 dataset (Kaggle bryanpark/finnish-single-speaker-speech-dataset). Medium needs Piper >=1.5. https://huggingface.co/rhasspy/piper-voices/tree/main/fi/fi_FI/harri [P].
- Run: `python3 -m venv …; pip install piper-tts; python3 -m piper_tts.download_voices fi_FI-harri-medium; python3 -m piper_tts -m fi_FI-harri-medium -f out.wav -- 'Hei.'` (module name as printed by the fetched `docs/CLI.md`; older releases use `-m piper`, so check `--help`) [U].
- GPL: call as an optional external process the user installs; do not bundle.

**OpenAI:** see corrections. https://developers.openai.com/api/docs/deprecations [P].

**Web Speech / macOS:** `say -v '?'` on this Mac (run today) lists `Satu (fi_FI)` plus Eddy, Flo, Reed and others. Whether the browser's `speechSynthesis.getVoices()` exposes Satu is [U]; filter by `lang` prefix `fi` and handle none.

**Pin:** cache files by hash(provider, voice, rate, text). Azure primary, Web Speech fallback, Piper optional.

## 9. Kotus list, frequency, dictionaries

https://kotus.fi/sanakirjat/kielitoimiston-sanakirja/nykysuomen-sana-aineistot/nykysuomen-sanalista/ [P]
- Release "Nykysuomen sanalista 2024" (TXT, updated 2025-04-11), UTF-8: https://kaino.kotus.fi/lataa/nykysuomensanalista2024.txt (not downloaded; **delimiter and header row [U]**).
- Fields: hakusana, homonymia, sanaluokka, taivutus (type number + gradation letter). Over 100,000 headwords.
- Licence: "Creative Commons Nimeä 4.0 Kansainvälinen (CC BY 4.0)".
- Attribution: "Nykysuomen sanalista. Kotimaisten kielten keskus. Päivitetty 30.4.2024", plus access date and URL; add licence link and note changes (CC BY).
- Types (https://kaino.kotus.fi/sanat/nykysuomi/taivutustyypit.php [P]): 1-49 nominals, 50-51 compounds (`isoäiti`, `nuoripari`), 52-78 verbs, 99 uninflected/defective, 100 misspelling, 101 irregular pronoun.
- Gradation letters (https://fi.wiktionary.org/wiki/Liite:Suomen_sanojen_taivutustyypit [S]), each also reversed: A kk:k, B pp:p, C tt:t, D k:∅, E p:v, F t:d, G nk:ng, H mp:mm, I lt:ll, J nt:nn, K rt:rr, L k:j, M k:v.

**Frequency** (https://en.wiktionary.org/wiki/Wiktionary:Frequency_lists/Finnish [S])
- Leipzig Corpora Collection word lists, CC BY 4.0. **Recommended.**
- hermitdave/FrequencyWords (OpenSubtitles), content CC BY-SA 4.0 (https://github.com/hermitdave/FrequencyWords [P]).
- CSC 9,996-word newspaper list: CC BY-NC-ND 1.0; avoid. Parole list: academic/non-commercial.
- Surface forms need lemmatising (Voikko) before matching Kotus headwords.

**CEFR:** no openly licensed Finnish CEFR list found [U]. Wokabulary is CC BY-NC [S]. Derive tiers from frequency and curation; label them estimates.

**Fi-En dictionary:** kaikki.org Finnish (https://kaikki.org/dictionary/Finnish/): wiktextract of English Wiktionary (dump 2026-10-01); the per-language JSONL is marked deprecated, so plan on the raw English dump filtered by `lang_code: "fi"`. The page names no licence; Wiktionary text is CC BY-SA 4.0 (plus GFDL) [U here]. Keep it as a separately attributed, share-alike data file.

**Library licences:** `@yongsk0066/voikko` MPL-1.1 OR GPL-2.0+ OR LGPL-2.1+ (dictionary data licence [U]); `uralicnlp` Apache-2.0 (its downloaded models may differ [U]).

## 10. YKI

Yleisten kielitutkintojen perusteet (OPH, 2011), https://www.oph.fi/sites/default/files/documents/yleisten-kielitutkintojen-perusteet-2011.pdf [P, read in full; whether a newer edition exists is U].
- perustaso = levels 1-2 (A1-A2), keskitaso 3-4 (B1-B2), ylin 5-6 (C1-C2).
- Subtests: speech comprehension, speaking, reading comprehension, writing.
- Topics (same at all levels): A Minä ja taustani, B Koti ja asuminen, C Kauppa ja palvelut, D Kulttuuri, E Matkustaminen, F Terveys ja hyvinvointi, G Työ, H Ympäristö, I Yhteiskunta.
- Six language functions: information; opinions; feelings; getting things done; social conventions; managing communication.
- Reuse: the document has no licence statement; no terms for sample tasks found (contact yki-info@jyu.fi) [U]. Use topic names as tags and write original exercises.

## 11. Finnish grammar

VISK base: https://scripta.kotus.fi/visk/sisallys.php?p=N

- Cases §81, §1221: nom, gen, acc, part; iness, elat, illat, adess, ablat, allat, ess, transl; abess, instr, komit. §1221 puts ess/transl with the local group in the page headings as read.
- Moods §115: indikatiivi, konditionaali, potentiaali, imperatiivi.
- Infinitives §120, §492: A, E, MA.
- Total object §925-934: -n/nominative as in corrections; plural total object nominative -t; personal pronouns -t accusative.
- Rections §487: `väsyä` in the illative list; `altistua` under allative.

**Spoken** (https://uusikielemme.fi/spoken-language/typical-features-of-finnish-spoken-language-puhekieli [P for that site, which is a teaching blog])
- `viis` (final -i drop), `Haluuksä?` (same as "haluuks sä"), `me mentäis`: confirmed. `kakskyt`: confirmed [S].

**Tampere** (mostly pan-Häme; label it "Häme/Tampere, colloquial")
- `kylä` (= kyllä), `täälä`, `siälä` as "kaksois-l lyhentyy": confirmed, https://fi.wikipedia.org/wiki/Tampereen_murre [S]. It is limited to a few words, not a general rule.
- `moro`, `nääs`: widely cited Tampere words [S]; `nääs` is stereotypical and rare in real speech [S].
- `mettä` (metsä): ts → tt [S].
- `nuari` (nuori, diphthong opening), `rotvalli` (kerb), `nysse` (bus): only jokey sources or none [U]. Have a native speaker or the Kotus dialect sources check before seeding; `nysse` is commonly "nyt se" [U].

## 12. Anki

- **Text import headers** (https://docs.ankiweb.net/importing/text-files.html) [P]: `#separator:` (Comma, Semicolon, Tab, Space, Pipe, Colon), `#html:true|false`, `#tags:`, `#columns:`, `#notetype:`, `#deck:`, `#notetype column:N`, `#deck column:N`, `#tags column:N`, `#guid column:N`.
- **.apkg:** `@shbernal/anki-apkg-export@6.2.1` (2026-11-12, MIT, node >=24, deps `fflate`, `sql.js`): maintained fork, reads and writes [P registry; features S]. The original `repeat-space/anki-apkg-export` is reported unmaintained [S].
- **Pin:** ship TSV with these headers and a stable `#guid column` first; add .apkg only if needed.

## Unverified

1. Exact FSRS-7 card/revlog key list (assembled, not from a printed object).
2. Minimum review count for optimisation.
3. Structured-output support page for `gpt-6-luna` / `gpt-6.2-sol`.
4. Nitro actually binding to 127.0.0.1 with `HOST`; service-worker approach.
5. Tailwind dark override; `text-`/`border-` keyword utilities.
6. Azure and ElevenLabs terms on keeping cached audio; Azure paid price.
7. Piper module name/CLI flags on 1.9.2; Satu in the browser's voice list.
8. Kotus file delimiter/header; gradation table from a Kotus primary page.
9. Open Finnish CEFR list; Wiktionary/kaikki licence text; Voikko dictionary and UralicNLP model licences.
10. YKI sample-task reuse terms; newer perusteet edition.
11. `nuari`, `rotvalli`, `nysse`; `onnistaa`/`unohtaa` rections from a Kotus primary entry (dictionary pages did not load).

## Hands-on checks (orchestrator, 2026-12-23)

Run on macOS 27, arm64, Node 25.8.1. These settle items 1, 4, 5 and part of 7, 8 and 9 above.

- **FSRS-7 card keys:** `stability, stabilityFast, difficulty, state, scheduleStatus, dueAt, lastReviewAt, cardId, reps, lapses, scheduledDays, learningStep`. **Revlog:** the same without `reps` and `lapses`, plus `reviewTime` and `rating`; all but these two describe the state before the review.
- `rollback()` returned the previous card exactly. ISO date strings are rejected.
- **Loopback:** `HOST=127.0.0.1 node .output/server/index.mjs` listens on 127.0.0.1 only.
- **CSRF:** cross-site server function calls get 403, but a forged `Host` with a matching `Origin` passes, and server routes are not covered.
- **Voikko in a production build** fails unless `nitro({ traceDeps: ['@yongsk0066/voikko*'] })` is set. Without the trailing `*`, the dictionary is missing.
- **Tailwind:** clearing `--color-*`, `--shadow-*`, `--ease-*`, `--animate-*` and `--text-*` removes those utilities. `transparent` and `current` remain, and so does `transition-all`. Overrides under `[data-theme="dark"]` work.
- **Kotus file:** tab-separated, UTF-8, header `Hakusana, Homonymia, Sanaluokka, Taivutustiedot`. Compounds have an empty inflection field.
- **UralicNLP Finnish model:** Omorfi and FINCG, "GNU GPL" in its own metadata.
- **macOS `say -v Satu`** writes AAC files offline, at different rates.
- **FTS5** with `unicode61 remove_diacritics 0` keeps `ä` and `a` apart; `trigram` finds parts of compounds.
