# QA reports

The newest is first. The Phase 2 report is below it, as it was.

# Phase 3, with the full course (T3.9)

2026-12-23. The auditor tested a production build with all 1,680 items, on temporary data folders, in headless Chromium at 1280, 768, 700, 390 and 320 px.

## Verdict

The auditor's verdict was **fail, narrowly**: no blocker, 3 major findings and 11 minor ones. The orchestrator then fixed all three major findings and ten of the minor ones, and tested the fixes. **The auditor has not checked the fixes.**

| Id | Finding | Now |
|---|---|---|
| A-01, major | `*form*` marks shown as asterisks in five places | Fixed. The content check refuses marks in fields that are drawn as they are. A sweep of all 70 chapters and 26 other pages at 320, 390 and 768 px finds none |
| A-02, major | Going back to a long list lands at the top | Fixed on Finnish, Words and English. The list is where it was, and focus is on the row that was open. `course.spec.ts` |
| A-03, major | "Show words" on a pack seems to do nothing | Fixed. The list comes into view and gets focus. A "Search" button at the top of Words and English goes past the packs. `course.spec.ts` |
| A-04 | axe reports `target-size` for a control that lies half under the bottom bar | Left as it is. Scrolling clears it, focus is never hidden, and a fixed bar always covers something. axe finds nothing on Finnish, Words and Doubtful items at 1280, 390 and 320 px in both themes |
| A-05 | Hyphenation inside tables of forms | Fixed |
| A-06 | Cited forms larger than the text in a chapter's first paragraph | Fixed |
| A-07 | A sentence as the answer set as large as a headword | Fixed: the rule that sizes the question now sizes the answer |
| A-08 | "52 left" does not move | Fixed: "52 left, 14 of them coming back". The first number still equals the one on Today (REQ-024) |
| A-09 | "kala is a form of kala, not of peruna" | Fixed: "This is another word, *kala*, and not a form of *peruna*." |
| A-10 | Long cited phrases run past the column at 320 px | Fixed |
| A-11 | Doubtful items squeezed on a phone, the reason without a label | Fixed |
| A-12 | The browser's blue cross in the search field | Fixed |
| A-13 | "Edit" 8 px out of line | Fixed |
| A-14 | English items light up "Words"; "Play a English sample" | Fixed: English items have their own address under `/english` |

The auditor also asked whether the six items that their author doubted belong with the doubtful ones. They do: REQ-022 asks for one place, so the page now has two parts, "Marked by you" and "The author was not sure".

## What the auditor found in order

- Three chapters, a pack and the English set started by keyboard, 25 reviews, undo, leaving and coming back: 25 log rows for 25 grades.
- 84 revealed cards, right, wrong and rejected.
- Nothing scrolls sideways or is cut, on every chapter and on 1,676 of 1,680 item pages.
- Focus always visible, target sizes, 200% zoom, no page errors, and no request outside `127.0.0.1`.

## Not checked

Sound, a screen reader, a real phone, browsers other than Chromium, regional notes, English recall cards, and everything of Phase 4.

# QA report: Phase 2 slice (T2.8)

First audit and re-check both on 2026-12-23, on production builds with temporary data folders. The re-check covers the build made at 02:15, after all 28 findings were worked on.

## Verdict

**T2.8 can close: no open P0 or P1.** All five P1 findings are fixed. Of the 23 P2 findings, 21 are fixed, one is settled in the specs, and QA-13 is fixed except for its live commands, which were read and not run. Five new P2 findings are open (QA-29 to QA-33).

`pnpm test:e2e`: 24 passed. Two of these tests are new. Both fail on the first audit's build.

**Not covered:** the dialog "Leave without saving?" is in the source but not in this build. It changes how leaving works after a failed save, so it needs its own check.

## After this report (added by the orchestrator, not by the auditor)

The build made after this re-check contains the leave dialog and fixes for QA-29 to QA-33. The orchestrator wrote and tested these fixes; the auditor has not checked them. `pnpm test:e2e`: 27 passed, with three new tests in `leaving.spec.ts` (the dialog, a slow save, focus after "Keep editing"). QA-29 and QA-30 have unit tests in `tests/srs/database.test.ts`.

Two parts remain: a server that hangs is not counted as failed after some seconds (QA-32), and `.restore-state.json.tmp` is not cleared (QA-30).

## Open at the time of the re-check

| Id | Where | What happens | What should happen |
|---|---|---|---|
| QA-29 | `backup.server.ts:150` | Restore counts newer reviews by the clock. Back up at 2 reviews, set the clock back an hour, grade 3 more: `pnpm db restore` says "0 reviews are newer", but 3 would leave the database. The replaced files are kept | Count log rows that the copy does not have (REQ-020) |
| QA-30 | `backup.server.ts:58`, `:109` | A process killed while it makes a copy leaves `backups/.tmp-*.db`, a full copy of the database, and nothing ever removes it. A restore killed at the wrong moment leaves the tiny `.restore-state.json.tmp` in the same way | Remove old ones at the next start |
| QA-31 | `EditDialog.tsx:50`, `:95` | After "Keep editing", by button or by `Esc`, focus falls to `body` | Focus goes back to the field that was being edited |
| QA-32 | `useReview.ts`, `call.ts` | If the server hangs, pressing "Leave review" does nothing visible. Tried for 6 seconds: the line still says "Graded Good", and there is no "Try again". When the server answers, the grade is saved and the page leaves. Closing the tab is still possible, with a warning | Say that the grade is still being saved, and count it as failed after some seconds |
| QA-33 | `Answer.tsx:118`, `starter.ts` | The fix for QA-21 puts quotes around remarks as well: ‘weak, then strong’, ‘open to revision’, ‘Britain: discussion began’. `DESIGN.md` 2.3 asks for quotes around English glosses, and these are not translations | Quotes for translations only |

## Status of the first 28

| Id | Status | Checked by |
|---|---|---|
| QA-01 | Fixed | Leaving by the button, Back and `N` while a save is slow, fails or loses its reply. Also a second grade that fails, a lost undo, a card changed elsewhere, and a killed server. The page stays, names the grade, and leaves once it is saved. Reload and a second Back make the browser ask. No false warning when all is saved |
| QA-02 | Fixed | Seven kinds of loss: missing, empty, header gone, pages overwritten, cut in half, not a database, empty but valid. Each one refuses, keeps the copies, and is repaired by the command it names. `pnpm db restore` killed before each of its 20 file changes, again with the database missing, and again with a second kill during recovery: the old database or the refusal every time, never an empty start. A richer copy is kept under another name. The copy at close holds everything after SIGTERM, SIGINT and SIGHUP |
| QA-03 | Fixed | Field and buttons clear of the bar at 200% zoom. No covered focus at four sizes |
| QA-04 | Fixed | Test |
| QA-05 | Fixed | Test |
| QA-06 | Fixed | Six edits, with double spaces, a full stop, a slash, decomposed letters, and the answer removed from the list by hand |
| QA-07 | Fixed | No gap, two underscores, and blank lines are refused with a reason |
| QA-08 | Fixed | "Rule note is too long: 1,000 characters, and the limit is 900." |
| QA-09 | Fixed, see QA-31 | `Esc`, Cancel and the close button ask. Repeated `Esc` never discards. Also asks after a failed save |
| QA-10 | Fixed, see QA-29 | Clock back 30 minutes: undo takes back the newest grade |
| QA-11 | Fixed | 2,834 comparisons over 89 random histories of grades, undo and time passing, including the clock going back: no difference in number, session or "Continue". Every "next card" time was right |
| QA-12 | Fixed | Focus goes to the main area after leaving and after `N` |
| QA-13 | Fixed on test folders | The message names the newest copy, its reviews and the commands. For the real folder it names `pnpm backups` and `pnpm restore <file>`: read, not run |
| QA-14 | Settled | REQ-019 now exempts `/assets/` |
| QA-15 | Fixed | Malformed, empty, oversized and invalid calls: name, code and place only. No typed text and no dummy key |
| QA-16 | Fixed | No Finnish form breaks over a line on any card at 320, 390 and 768px |
| QA-17 to QA-20 | Fixed | Screenshots at 320, 390, 720, 768 and 1440px |
| QA-21 | Fixed, see QA-33 | All glosses read: single quotes, curly apostrophes |
| QA-22, QA-23 | Fixed | Screenshots |
| QA-24 | Fixed | The explanation by the stem is right. That spoken Finnish "shortens" the ending is said without "often"; a Finnish reader should judge that |
| QA-25, QA-26 | Fixed | `put forward` is accepted, and the cue is `m…` |
| QA-27 | Fixed | The standard example is now `Pidän kahvista.` |
| QA-28 | Fixed | A run leaves no folder. Loading the config without a run (`playwright test --list`) still leaves an empty one |

Also run again on this build: 12 server kills in mid-grade, the queued grade, two tabs, a whole session by touch, the refusals of REQ-019, and axe on 66 page states (no violations, no sideways scroll). Speed with 9,999 cards and 100,000 log rows: 95% of reveals within 24 ms and of grades within 27 ms.

## Commands in the re-check

| Command | Result |
|---|---|
| `pnpm test:e2e` | 22 passed before the two new tests, then 24 passed in 41.1 s |
| `pnpm check` | typecheck, lint, test:unit and audit:ui pass |

`pnpm test:build` was not run again. The dark theme was checked again at 390px only.

---

# First audit

Kept as found. File and line numbers are those of the first build, and the results by requirement below are from before the fixes: REQ-001, REQ-020 and REQ-025 now pass, REQ-020 except for QA-29.

### P1 as first found

#### QA-01 A grade that fails to save after you leave is lost without a word (REQ-001)

- **Where:** `src/components/review/useReview.ts:118`, with the way out at `src/components/review/ReviewScreen.tsx:94`
- **Steps:** Reveal a card and press `3`. While the save is on its way, press "Leave review". The save then fails.
- **Seen:** The review screen said "Graded Good, next in 10 minutes." Today then opens and shows no message. The database has no row. The failure goes to a screen that is no longer there. Reloading with one grade being saved and another waiting also drops both without a warning.
- **Expected:** `specs/architecture.md` section 3: "A grade that fails stays on screen and is sent again." Keep unsaved grades outside the review screen, or hold the user there until they are saved, and warn on reload.
- **Why not P0:** It needs a failed save and leaving within the same moment, and the card stays due.
- **Test:** `REQ-001 leaving while a grade fails to save says so`

#### QA-02 If `vire.db` is missing, the app starts empty and overwrites the newest copy (REQ-020)

- **Where:** `src/db/open.server.ts:34-42`. The window that leads here is `src/db/backup.server.ts:155-156`
- **Steps:** Grade 4 cards, then stop and start the app, so that `start.db` holds 4 reviews. Stop it, remove `vire.db`, start it.
- **Seen:** An ordinary Today page and no warning. `start.db` now holds 0 reviews. The day's copy also held 0, because it was made before the first review, so no copy with the reviews was left.
- **Also reached by:** Killing `pnpm db restore <file> --yes` between moving the old files aside and putting the copy in place. The next start is empty and `start.db` is overwritten. In that case the old files are still in `backups/replaced-*`.
- **Expected:** If there is no database but there are copies, or a `.restore-incoming.db`, refuse to start and say how to restore. Never replace a copy with one that has fewer reviews.
- **Test:** `REQ-020 a missing database does not replace the copies with an empty one`

#### QA-03 At 200% zoom the answer field is hidden behind an empty bar (REQ-025)

- **Where:** `src/components/review/ReviewScreen.tsx:134-141` (the bar keeps its height with nothing in it) and `:40` (`preventScroll: true`)
- **Steps:** Open a typed card in a 1440 by 900 window at 200% zoom.
- **Seen:** The field has focus but is fully covered, at 312 to 360px, by the blank bar. So are "Check" and "Show answer". Only the focus ring shows at the sides. Typing scrolls the field most of the way out, but the buttons stay covered. The same happens to "Check" at 640 by 360.
- **Expected:** `DESIGN.md` section 5: focus is "never hidden under the grade row (WCAG 2.4.11)". Section 3: all pages work at 200% zoom.
- **Test:** `REQ-025 at 200% zoom the answer field is not under the bottom bar`

#### QA-04 Every page has the title "Vire" (REQ-025)

- **Where:** `src/routes/__root.tsx:14`. No route sets its own
- **Steps:** Open Today, Finnish, Words, English, Memory, Capture, Review and an unknown address.
- **Seen:** `document.title` is "Vire" on all eight, so a screen reader user is not told that the page changed.
- **Expected:** WCAG 2.4.2 (level A): titles such as "Review, Vire". axe only checks that a title exists.
- **Test:** `REQ-025 every page has a title of its own`

#### QA-05 Finnish inside English lines is not marked as Finnish (REQ-025)

- **Where:** `src/components/review/Answer.tsx:27` and `:86` (the form line), `src/lib/shared/fixtures/starter.ts:158` (a gloss without asterisks)
- **Steps:** Reveal all 12 cards and collect Finnish text whose nearest `lang` is not `fi`.
- **Seen:** `pöytä, adessive, t→d`; `osoite, inessive, t→tt`; `tavata, verb type 4, v→p`; `omena, total object -n`; `bussi, partitive`; `kerros + talo`; `syömään already ends in a long vowel and stays as it is`. An English voice reads these words.
- **Expected:** `CLAUDE.md`: "Finnish text carries `lang="fi"`", and WCAG 3.1.2 (level AA). The form line could go through `Forms`, with asterisks in the content.
- **Test:** `REQ-025 Finnish words are marked as Finnish, also inside English text`

### P2 as first found

| Id | Where | What happens | What should happen |
|---|---|---|---|
| QA-06 | `EditDialog.tsx:81-82` | Change "Answer" to `pöydän päällä` and save. Typing exactly that is then shown as "You wrote pöydän päällä, Expected pöydän päällä", with Again suggested | The shown answer is always accepted |
| QA-07 | `EditDialog.tsx:48-62` | A typed card can be saved with no gap and no accepted answers, so it can never match | Refuse, and say why |
| QA-08 | `EditDialog.tsx:64` | A rule note of 1,000 characters gets "cannot be empty, and each line is at most 600 characters". The limit is 900 | Name the field and its real limit |
| QA-09 | `Dialog.tsx:11-15` | `Esc` throws away unsaved edits without asking | Ask, or keep the text |
| QA-10 | `repo.server.ts:301`, `:357` | If the clock goes back between two grades (tried with 30 minutes), undo takes back the earlier grade, on another card | "Newest" follows the order of saving, not the clock |
| QA-11 | `TodayScreen.tsx:15`, `:103` | Leave after 6 cards: Review said 12 left, Today says 6. Leave after all 12 were graded once: Today says "Nothing to review now" with no "Continue", but `/review` still offers 12 | The two agree, and an open session can be resumed from Today |
| QA-12 | `ReviewScreen.tsx:94`, `AppShell.tsx:60` | After "Leave review", and after `N`, focus falls to `body` | Focus goes to the new page's heading or main area |
| QA-13 | `db.server.ts:60`, `datadir.server.ts:11` | A damaged database gives only "Vire could not open its data." `pnpm db restore` works on the development folder unless `VIRE_MODE=live` is set, which no document mentions (read in the code, not run) | Say what to do, and have a documented command for the real folder |
| QA-14 | `vite.config.ts:29-31` | `/assets/*` answers 200 to a foreign `Host`, `Origin` and site. `/%E0%A4%A` answers 400 with no security headers. Neither holds data | Refuse, or write the exception into REQ-019 |
| QA-15 | `src/start.ts:17-27` | The framework logs a stack trace for a malformed function call, with its first characters: `"salainen m"... is not valid JSON` | Name and code only. It takes a hand-made request |
| QA-16 | `app.css:42-45`, `Forms.tsx:7` | Cited forms break across lines: `nuk-/kuun`, `Pi-/tää`, `Me-/nen`. At 320px `-maan` splits after its own hyphen. In a grammar note these look like morpheme boundaries | Cited forms do not break |
| QA-17 | `Answer.tsx:93` | At 720 and 768px the rules over the contrast pair stop about 27px short of every other rule, and its second column does not line up with "Spoken" | One right edge and one column line |
| QA-18 | `Answer.tsx:66` | From 640px, the reason for a mismatch sits almost on top of the expected form | Space as between the other groups |
| QA-19 | `ReviewScreen.tsx:134-137` | Before reveal, a lone hairline near the bottom divides nothing. While scrolling, text is cut off above the notice line with no edge | A rule only where something is divided |
| QA-20 | `GradeRow.tsx:33` | After a failed save, three of the four grades do nothing but look the same as the one that works | They look unavailable |
| QA-21 | `Answer.tsx:107` | Contrast glosses have no quotes although `DESIGN.md` 2.3 asks for them, and other glosses mix marks: `‘I'm going to bed.’` | Single quotes, with curly apostrophes |
| QA-22 | `ShortcutsDialog.tsx:18-27` | Keys sit a few pixels above the baseline of their descriptions | One baseline |
| QA-23 | `TodayScreen.tsx:87`, `AppShell.tsx:132` | At 320px "all new" wraps, and "Memory" ends about 4px from the screen edge | No wrap, even margins |
| QA-24 | `starter.ts:158` | "syömään already ends in a long vowel and stays as it is" does not explain the rule: `nukkumaan` ends the same way. What matters is the stem: `nukku-` ends in one short vowel and contracts, `syö-` ends in two vowels and keeps `-mään` | Explain by the stem |
| QA-25 | `starter.ts:182-183` | "She ___ a compelling case": the card's own reason calls `put forward` right, but typing it is a mismatch | Accept `put forward` and `puts forward` |
| QA-26 | `starter.ts:182-185` | The same card has no cue, and `built`, `set out` or `laid out` also fit | Add a cue such as `m…` |
| QA-27 | `starter.ts:144` | `Tykkään kahvista` is labelled "Standard" on a card that calls the word informal and everyday. **Unsure:** the word is in dictionaries, so this may be intended | A Finnish reader decides |
| QA-28 | `playwright.config.ts:8` | Each run leaves its `vire-e2e-*` folder in the temporary directory | Remove it at the end |

### Results by requirement

| REQ | Result | Basis |
|---|---|---|
| 001 | **Fail** (QA-01) | The rest holds. In 24 kills of the server in mid-grade, on two builds, no acknowledged grade was lost, none was saved twice, and card and log always agreed. The longest interval in 25 simulated days was 103 days. Personal weights: not testable yet |
| 002 | Pass, except QA-10 | A session of 32 grades undone to its start left every card exactly as it was. Lost replies, a stale undo and a reload are handled. Changed weights and leech tags were not tested here |
| 004 | Pass | 25 simulated days and 92 reviews: never two cards of one note on a study day. The choice between due siblings is covered by unit tests only. Contrast drills: not built |
| 010 | Pass for listed answers | Lists, `ä`/`a`, case, spaces, punctuation, NFD input. The analyser and the rules for spoken forms are T3.1: not testable yet |
| 019 | Pass, except QA-14 and QA-15 | Loopback only. Pages, routes and functions refuse foreign `Host`, `Origin`, sites and ports. No dummy key in the pages, client files or log. Exports: not built |
| 020 | **Fail** (QA-02) | The rest holds: a daily copy on a new study day without a restart, 14 kept, restore from a damaged database, count of newer reviews, refused while the app runs. Restore from settings: not built |
| 023 | Pass | 9,999 cards and 100,000 log rows, headless Chromium. Reveal: 95% within 25 ms (31 samples). Grade to next card: 95% within 32 ms (60 samples). Synthetic data, one run |
| 024 | Pass | 10 Finnish and 5 English new cards offered. With 998 due, new cards were held back and Today said so. The order by recall is covered by unit tests only |
| 025 | **Fail** (QA-03, 04, 05) | axe: no violations in 132 checks over 15 states, both themes and five widths. Nothing scrolls sideways. Theme set before first paint. Reduced motion respected |
| 026 | Not testable yet | Only the 12 starter cards exist |

REQ-006, 017 and 018, as far as built, also hold: the answer is in neither the HTML, the page nor the accessibility tree before reveal, and whole sessions work by keyboard alone and by touch alone. The setting that turns single keys off has no interface yet.

### The queued grade and the progress line

Tried: a delayed first grade, a changed choice, a failed first grade, a lost reply, undo with a grade waiting, a second undo during the save, the card changed in another tab, and leaving with a grade waiting. The waiting grade never reached another card or another version, and nothing was saved twice. The only losses are those in QA-01.

"Left" stayed at 12 while cards were coming back, then counted down to 1. It never rose in 25 simulated days.

### The 12 cards

Voikko knows every standard Finnish word on the cards, and gives each typed answer the case or person that its card claims. The words it does not know (`mä`, `meen`, `nukkuun`, `ootan`, `osotteessa`) are spoken ones. I found no wrong Finnish form. The faults are in explanations and accepted answers: QA-24 to QA-27. A native speaker has not read them.

### Visual judgement

Read against `DESIGN.md` section 1. The hierarchy holds without colour, the studied word is the largest thing on the page, and there are no boxes, tiles or decoration. It does not look like a template. The faults are in alignment and rhythm: QA-16 to QA-19 and QA-21 to QA-23.

### Specs to settle

1. **Undo in an answer field.** REQ-002 and the table in `DESIGN.md` section 7 say undo works outside text fields. The notes under that table say `Cmd/Ctrl+Z` works in an empty answer field, and also that `Cmd+Z` always belongs to the field. The app follows the first note.
2. **Static files.** REQ-019 says every request with a foreign `Host` is refused. `vite.config.ts` exempts static files.
3. **Missing database.** REQ-020 does not say what happens when there are copies but no database.
4. **"To review".** No spec says whether cards due within 10 minutes count on Today. Review counts them, Today does not.

### Not checked

- A real screen reader. Names, roles, order and live regions were read from the accessibility tree.
- Safari, Firefox and a real phone. Only Chromium, with emulated touch.
- `VIRE_MODE=live` and the real data folder, on purpose.
- Contrast where axe answered "incomplete", which was mostly text partly under the bottom bar. The same colours pass elsewhere.
- Windows high contrast mode, a full disk during a save or backup, and a change of time zone or clock change in the middle of a session.

### Commands

| Command | Result |
|---|---|
| `pnpm test:e2e`, last two runs | 17 passed, 5 failed (QA-01 to QA-05), 45.0 s and 42.5 s |
| `pnpm check` | typecheck, lint, test:unit and audit:ui pass |
| `pnpm test:build` | build smoke test passed |
| `pnpm db list`, `seed`, `backup`, `restore` on temporary folders | As described above |

The screenshots of the first audit were deleted by later test runs, because Playwright empties `test-results/`.
