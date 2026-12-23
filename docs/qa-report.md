# QA reports

The newest is first. The older ones are as they were.

**After the recheck below, by the builder:** QA5-40 (the two files under Import) and QA5-41 (the password field in the dialog) are fixed, with tests in `tests/e2e/access.spec.ts`. The auditor has not looked at these two again.

# Phase 5, closing check: QA5-35 to 39 and signing in on the page (T5.3, T5.7)

2026-12-24, 00:55. By the auditor of the earlier rechecks. I began on the build `fix7`. While I tested, three source files changed (`call.ts`, `access.ts`, `access-gate.server.ts`), so the dialog was checked again on `fix8`, whose `src` equalled the working tree. Temporary data, headless Chromium.

## Verdict

- **T5.3 can close.** No P0, P1 or P2 is open.
- **T5.7 can close for what can be checked here.** Nobody has tried it on a real phone or through Tailscale.

## Open

| # | Where | What I did and saw | What should happen |
|---|---|---|---|
| QA5-40, P3 | `src/components/settings/Import.tsx:235` | What is left of QA5-39. Pressed "Template to fill in" after the session had ended: a failed download, and nothing on the page about it. "Instructions for an AI" is the same kind of link in the same line of code; I did not press it | Ask the server first, as the exports now do |
| QA5-41, P3 | `src/components/SignInDialog.tsx:33` | After a wrong password the field has no `aria-invalid` and is not tied to the message. The sign-in page has both. The message is an alert and focus is in the field, so it is still announced | The same as on the sign-in page |

QA5-06 stays as a known P3.

## Confirmed

| What | Result |
|---|---|
| QA5-35 | Fixed. The message wraps. No sideways scrolling at 320, 390, 720 and 1440 px |
| QA5-36 | Fixed. "Sign in again" opens over the page, and what was refused goes on afterwards |
| QA5-37 | Fixed, by its unit test and by reading the code |
| QA5-38 | Fixed. `lang="fi"` seen on Bring back and on its message. The doubtful list was read in the code only |
| QA5-39 | Fixed for the four exports (one was pressed). Without a session: the question, then the file, or the reason if the question is closed. With the server stopped: the reason |

The dialog:

| What | Result |
|---|---|
| Focus and keyboard | Starts in the password. After a wrong one it is back there with the text selected. Escape closes only the question, not the form or drawer below, and focus goes back to where it was. Shortcuts do nothing behind it. A password with digits, spaces and shortcut letters is typed as text |
| Looks | 320, 390 and 1440 px in both themes: plain, wrong, too many, over a form, over the drawer. axe is clean |
| Several refused at once | Two refused requests open one dialog. After signing in each goes out once |
| Nothing twice | One log, one drawer step, one undo, one deck, one capture and one added word, each refused first and then saved once |
| An answer lost as the session ends | **On `fix7` this made two decks.** On `fix8` it makes one, and says that Vire could not be reached. New test: fails on `fix7`, passes on `fix8` |
| Signed in from another tab meanwhile | Closing the question and "Try again" saves the grade once (`fix7`) |
| A phone-sized touch window through an HTTPS proxy | Wrong password, right password, grade saved once (`fix7`) |

## What was run

- `fix8`: `recheck` and `access`, 22 of 22 passed.
- `fix7`: the same two with `accessible-studied`, 34 of 34 passed, before the last test was added.
- `fix7`: `say`, `edit` and `access` unit tests, 27 of 27 passed. `tests/ui/call.test.ts`, which is newer, was not run by me.
- `tsc` and `eslint` on `recheck.spec.ts`: clean.
- Two tests were added to `recheck.spec.ts`: signing in over the drawer and over a form, and the lost answer.
- **A mistake of mine:** my first run on `fix7` overlapped with the coordinator's unit run. In that run `tests/audio/say.test.ts` timed out after 30 s. Alone it passes, so load is the likely cause.

## Not checked

- A real phone, Safari, the home-screen app, real Tailscale, a password manager, a screen reader.
- The whole suite, the unit tests and `pnpm check` on `fix8`.

# Phase 5, final recheck: the last fixes, suspended cards, and signing in (T5.3, T5.7)

2026-12-24, 00:35. By the auditor of the earlier rechecks. Production build in the scratch folder `fix4`, with `src` equal to the working tree. Temporary data, headless Chromium.

## Verdict

- **T5.3 stays open for two P2, QA5-35 and QA5-36.** It can close when each is fixed or listed as known. No P0 and no P1. QA5-27, QA5-30 to 34, B1 and B2 are fixed.
- **T5.7: the check by the auditor is done, and signing in works.** No P0 and no P1. QA5-36 belongs to it. Nobody has tried it on a real phone or through Tailscale.

## Open

| # | Where | What I did and saw | What should happen |
|---|---|---|---|
| QA5-35, P2 | `src/components/memory/MemoryScreen.tsx:258`, `src/components/BringBack.tsx:24` | Memory, "Suspended cards", Bring back while the server does not answer. The message is one line that cannot wrap: the page becomes 469 px wide at 390 and at 320 px, and the end of the message is off the screen. The message about being signed out is longer. The test for it in `tests/e2e/recheck.spec.ts` fails, 2 of 2 | The message wraps (REQ-025) |
| QA5-36, P2 | `src/components/call.ts:10` | Ended the session while a page was open. Every page then says "Sign in again in another tab, then try again here", with only "Try again". The README has the user add Vire to the home screen, and `public/manifest.webmanifest` opens it as `standalone`, which has no tabs. There the advice cannot be followed: the way out is to close the app and open it again, and a grade that was not saved yet is lost. Seen in Chromium; what it means on an iPhone is a conclusion, not a test | A way to sign in from the message itself, or words that fit the phone |
| QA5-37, P3 | `src/components/review/edit.ts:64` | Changed the answer `pöydällä` to `lattialla`. The pair under the rule still shows `pöydällä` and `pöytää`. The form has no field for it; only emptying the rule note removes it. "Form" and "Rule note" also stay, but those can be edited | The pair goes with the old answer, or can be edited |
| QA5-38, P3 | `src/components/BringBack.tsx:22`, `MemoryScreen.tsx:232`, and older hidden names such as `DoubtfulScreen.tsx:54` | Read in the code: the hidden name of "Bring back" and the message after it hold Finnish without `lang="fi"`, so a screen reader says it with an English voice | `lang` on the Finnish part |
| QA5-39, P3 | `src/components/settings/Exports.tsx:18` | Pressed "Everything (JSON)" after the session had ended. The browser reports a failed download, `json.txt`, and the page says nothing | The page says that the user is signed out |

QA5-06 stays as a known P3.

## Confirmed

| What | Result |
|---|---|
| QA5-27 | Fixed. `?pack=` with nonsense, an unknown id or nothing gives the whole list, on English and Words |
| QA5-30 | Fixed. With the columns swapped the examples stay out, and level and note are kept |
| QA5-31 | Fixed. The template as a tab-separated `.txt` adds 1 item and leaves out 3 example rows |
| QA5-32 | Fixed. The preview counts the rows it leaves out. A numbered `#` column no longer hides rows |
| QA5-33 | Fixed. Rule 9 now asks for the whole sentence and its English meaning |
| QA5-34 | Fixed. Damaged letters in a note or example, and a spoken example in an English file, are named by line and not saved |
| B1, REQ-010 | Fixed. After the change `pöydällä`, `pöydälläni` and `pöydillä` are all wrong. A list written in by the user is taken as written, with the new answer first |
| B2, REQ-008 | Fixed. Memory lists suspended cards, 50 at most, and says how many more there are. Bringing one back works there and on the item, by keyboard, and the schedule is the same to the last field. Focus goes to the heading or the card. A card that left the course has no button and is not listed |
| Sign-in page | Focus starts in the password, then the button. An empty, wrong or sixth password each get their own message, and focus is back in the field. The sixth is refused even when right, and a device that was signed in still works. The saved theme is kept. axe is clean and nothing scrolls sideways, in both themes. Also readable with doubled text at 390 px |
| Settings, "Other devices" | Off, one device, two devices, and a failed sign-out all say what is so. The link at the top leads to it, and the two buttons follow. Signing out everywhere ends both |
| A session that ends during a review | The grade is kept on the page, and saved once after signing in again. New test in `recheck.spec.ts` |

## What was run

- `playwright test access transfer filters remediation`: 38 of 38 passed.
- `playwright test recheck`: 17 passed, 1 failed. That failure was a mistake in my new test. Corrected, it fails on QA5-35 alone, 2 of 2; the other new test passed 2 of 2.
- `vitest run` on `edit`, `transfer`, `leech` and `access`: 49 of 49 passed.
- `tsc` and `eslint` on the changed test file: clean.
- Probes and screenshots at 320, 390 and 1440 px in both themes, of the sign-in page (plain, wrong, too many), "Other devices", suspended cards and the item page. All were opened, on contact sheets.

## Not checked

- A real phone, Safari, the home-screen app, real Tailscale, a password manager.
- A screen reader. Names, roles and focus were read from the page only.
- That the 15 minutes end, in the browser. The unit tests cover the counting.
- The whole suite and `pnpm check`: not run by me on this build. The security of the sign-in: reviewed separately.

# Phase 5, last check: import files, QA5-26 to 29 and the menu icons (T5.3)

2026-12-23, 23:40. By the auditor of the second and third rechecks. Production build in the scratch folder `final5`, with `src` equal to the working tree. Temporary data, headless Chromium.

## Verdict

**T5.3 opens again, because of one P2 in the new import: QA5-30.** No P0 and no P1. No data is lost: an import only adds.

| Gate | Verdict for what changed | Evidence |
|---|---|---|
| 2 End to end | **Fail**: QA5-30 | `transfer.spec.ts`: the 5 tests that were there pass, the new one for QA5-30 fails (2 of 2). The whole suite was not run |
| 3 Accessibility | Pass | axe on the preview of a file. Links in the bar and in both rails are named by their words, and FI and EN are hidden from screen readers |
| 5 Screenshots | Pass | 18 taken and looked at: the menu at 320, 390 and 1280 px and in the narrow rail, and the new part of Import, in both themes. The icons are clear and on one line |
| 6 Security | Pass | HTML, scripts and formulas in a file are shown as text, nothing runs. The production guard and the transfer tests pass on this build (105 in three files), and no key name is in the client files |

## New findings

| Id | Where | What I did, and what happened | What should happen |
|---|---|---|---|
| QA5-30, **P2** | `src/db/import.server.ts:723`, `:740` | Fill in the template, choose it, and set the front to `meaning` and the back to `word`, to practise from English. The examples in the template become cards ("# viitsiä", "# imply"), and level, note and examples are left out without a word. The header still names `word` and `meaning`. The table in the preview shows the odd rows, for who looks | REQ-014: rows that start with `#` are left out, and the other columns are read, whichever side is the front |
| QA5-31, P3 | `import.server.ts:639` | Save the template from Excel as "Text (Tab delimited)", `.txt`. It is taken for an Anki file: the header and the examples become cards, and the other columns are lost. As `.tsv` or `.csv` it works | A header with `word` and `meaning` is enough |
| QA5-32, P3 | `import.server.ts:740` | Rows with `#` vanish without a word, by their first cell and not by `word`. A file with the columns `#,word,meaning` and `#1`, `#2` "adds 0 items" and gives no reason. So does a word that a spreadsheet turned into `#NAME?` | Say how many rows were left out, and look at `word` |
| QA5-33, P3 | `src/server/import-help.server.ts:70`, `import.server.ts:855`, `:862` | Rule 9 has gap sentences and grammar questions put in `word`, with the answer in `meaning`. The table above it says that `meaning` is in English. The card asks "What does this mean?" above "Kirja on ___ (pöytä).", and "pöydällä" is marked as English, for the screen reader too | Leave such entries out and list them, or ask "Recall the answer." without marking the language |
| QA5-34, P3 | `import.server.ts:760`, `:827` | A letter damaged by an old encoding is caught in `word` and `meaning` only. In a note or an example it is saved as it is. In an English file a spoken example is dropped, and the preview does not say so | As REQ-014 says: added without it, and the preview tells |

Only QA5-30 has a test.

## Verdicts

- **REQ-014: met but for QA5-30.** The two files download and fit the importer.
- QA5-26, P3: **fixed**.
- QA5-27, P3: **partly**. The address is clean after arriving, and reload, Back and Forward agree with the list. An id that is not a uuid is still not ignored: `/english?pack=nonsense` says "The request was not valid." Returning nothing from `validateSearch` (`english.index.tsx:8`, `words.index.tsx:8`) does not take the raw value away; that the router passes it on is my guess. An unknown uuid says "Nothing here yet." A reload cures both
- QA5-28, P3: **fixed**. DESIGN.md names the button.
- QA5-29, P3: **fixed**. A save that fails keeps the text, and other text typed meanwhile stays.

## The instructions, read as a strict AI

I followed them on nine messy entries, and all nine were taken without a complaint. Limits, levels, asterisks and column names agree with the importer, and the marking of forms and registers with the content guide. The one contradiction is QA5-33.

## Attacks that found nothing

- Semicolons, tabs, CRLF, the line ends of old Macs, a byte order mark, UTF-16, quoted line breaks, empty columns and rows at the end, short rows. Headers in another case, order and with spaces.
- Cells at exactly 600 and 900 characters, and beyond. A null character. `-kin` and `-ko` as words.
- Other people's files: a level such as "Beginner" is named and left out, and `front,back,level,note` is read as before.
- The same file twice adds nothing. JSON export and import gives level, note and example back.

## Not checked

Excel, Numbers and Google Sheets themselves: their files were imitated. One risk to try by hand: Excel with Finnish settings expects semicolons, so it may open the template, which has commas, in a single column. Also no real AI, no screen reader, and not the whole suite or `pnpm check`.

# Phase 5, third recheck: QA5-19 to 25 and the icons (T5.3)

2026-12-23, 23:28. By the auditor of the second recheck. Production build in the scratch folder `final4`, with `src` equal to the working tree. Temporary data, headless Chromium.

## Verdict

**T5.3 can close.** No P0, P1 or P2 is open. What is left is P3.

| Gate | Verdict | Evidence |
|---|---|---|
| 2 End to end | Pass | The orchestrator reports 128 of 128 on this build. That run was not repeated here. `filters.spec.ts` and `recheck.spec.ts` were: 25 of 25, with one new test for QA5-23 |
| 3 Accessibility | Pass, with P3 left | The names of links and buttons are their words alone, and every icon is hidden from screen readers. Nothing is wider than the screen at 320, 390 and 1440 px, nor with doubled text at 390 px |
| 5 Screenshots | Pass, with P3 left | 44 taken and looked at, on contact sheets: Today, Finnish, Words, English and Settings at 320, 390 and 1440 px and with doubled text, in both themes, and four of long lists |

Gates 1, 4 and 6 were not run again. The orchestrator reports that they pass.

## Verdict for each finding

| Id | Verdict | Seen how |
|---|---|---|
| QA5-06, P3 | Partly | Rows and pack names are readable now. With doubled text at 390 px the drop-downs still show "All l" and "Recently seen f", and the bar at the bottom takes 257 of 844 px |
| QA5-19, P2 | **Fixed** | `filters.spec.ts`. Also with Next pressed while a shorter list was on its way, and with a search or a level changed while the empty page was being answered. Back from an item to a page that has gone shows the last page. Focus is then on the page's body, as the row is gone |
| QA5-20, P3 | **Fixed** | `filters.spec.ts` |
| QA5-21, P3 | **Fixed** | `filters.spec.ts`, and by eye with both marks on every item at 320 px |
| QA5-22, P3 | **Fixed** | `filters.spec.ts`, by eye |
| QA5-23, P3 | **Fixed** as described, see QA5-26 | New test: `Enter` on Discard during a save does nothing, a failed save keeps the form, and Discard then works |
| QA5-24, P3 | **Fixed** as described, see QA5-27 | `Cmd`-click and `Shift`-click show the pack in the new tab, and the old tab keeps its level and list. A reload shows the pack |
| QA5-25, P3 | **Fixed** | `filters.spec.ts` |

## New findings, all P3

None has a test.

| Id | Where | What I did, and what happened | What should happen |
|---|---|---|---|
| QA5-26 | `src/components/capture/CapturePanel.tsx:174` | A save fails, then Discard. The field is empty, but "Your text is kept" from the failed save still stands there | Discard takes the old message away |
| QA5-27 | `src/components/words/WordsScreen.tsx:41` | The address and the list part ways. After "Show everything", a reload opens the pack again. Open one pack from Memory, then another, and go Back to the first: its address, but the second pack's list. With a pack that is not there: "The request was not valid." and a "Try again" that cannot help, or "Nothing here yet. Capture adds your own words." | The address follows what is shown, and an unknown pack shows everything |
| QA5-28 | `src/components/today/TodayScreen.tsx:119`, `DESIGN.md:168` | "Practise a chapter" has an icon. The rule allows them on buttons that add or download | Name it in the rule, or take it off |
| QA5-29 | `CapturePanel.tsx:104` | Press "Add 2 cards", and `Esc` before a slow save is done. The cards are added. Opened again, the panel offers the same word as if it were new. Not new in this build | An empty field |

## REQ-027

**Met.** The gap of QA5-19 is closed, and the new line about search and emptied pages is true.

## Not checked

A screen reader, other browsers, real touch. The whole suite, the smoke test and the production guard on this build. Views that have no new icon.

# Phase 5, second recheck (T5.3) and the filters (T5.5)

2026-12-23, 23:17. By a new auditor, who read the first two reports but wrote neither. Production build in the scratch folder `final3`, with `src` equal to the working tree. Temporary data, headless Chromium, no real provider.

## Verdict

**T5.3 cannot close yet, because of one P2: QA5-19, in the new filters.** No P0 and no P1. All the earlier P2 are fixed.

| Gate | Verdict | Evidence |
|---|---|---|
| 1 Unit and linguistic suite | Pass | `pnpm check`: all five parts pass. `vitest run`: 906 passed, 8 skipped, which need a build. `production-guard.test.ts` was run on this build separately: 74 of 74 |
| 2 End to end | **Fail**: QA5-19 | The suite as it was: 121 of 121 in 2.0 minutes. Three tests were added after that. Two pass, and the one for QA5-19 fails each time (4 of 4). The files that changed were run again, the whole suite was not |
| 3 Accessibility | Pass, with P3 left (QA5-20, 21, 22) | axe, Tab and layers in the same run |
| 4 `audit:ui` | Pass | In `pnpm check` |
| 5 Screenshots | Pass, with P3 left | 40 taken and looked at, on contact sheets: Today, Memory, Finnish, Words, English, capture and the drawer at 1440 and 390 px in both themes, and the lists at 320 px and with doubled text |
| 6 Security | Pass on the three named points | No key name, provider address or `process.env` in 110 client files, the hostile text test passes, `drizzle-kit check` is clean |

## The findings that were open

| Id | Verdict | Seen how |
|---|---|---|
| QA5-06, P3 | Partly | No page is wider than 390 px with doubled text in the state the test opens. Three things are left, see QA5-21 |
| QA5-07, P3 | **Fixed** | The title bar stays at the drawer's top, and no control stops under it, at 1440, 720, 390 and 320 px |
| QA5-11, P3 | **Fixed** | At 1440 and 390 px the deck's heading has focus and stands 64 px from the top. See QA5-24 for a side effect |
| QA5-16, P2 | **Fixed** | `recheck.spec.ts`. Drumming on the digit until 450 ms after the next card came, also with saves 0.9 s late, saves one grade. A digit works again after that. A double click on the choice does nothing to the next card either |
| QA5-17, P2 | **Fixed** | `recheck.spec.ts`. Also when the late look-up fails, and with a new look-up begun meanwhile |
| QA5-18, P3 | **Fixed** | `capture.spec.ts`, new test: a late answer and a late refusal |

## New findings

| Id | Where | What I did, and what happened | What should happen |
|---|---|---|---|
| QA5-19, **P2** | `src/components/words/WordsScreen.tsx:55`, `:137`, `:158` | Words, Progress "Not seen yet", 52 items, Next. Study three of them and come back to Words. It says "51 to 50 of 49", shows no rows, and has no Previous button. The same if Next is pressed while a shorter list is on its way. Changing a filter, or "Show all", brings the list back. Nothing is lost | The last page that exists |
| QA5-20, P3 | `src/components/words/FilterBar.tsx:33` | Press "Show all" by keyboard. The button goes away and focus falls to the page's body. In Chromium Tab still goes on from there; a screen reader loses its place | Focus moves to something that stays, such as Level |
| QA5-21, P3 | `src/components/words/NoteList.tsx:19`, `WordsScreen.tsx:215`, `FilterBar.tsx` | The right side of a row never wraps. By "Recently seen first", an item marked doubtful has its labels printed over the word at 320 px, and one that is also "unchecked" at 390 px. With doubled text at 390 px that happens to ordinary rows, Words is 392 px wide, a pack's name stands one letter to a line beside its buttons, and the drop-downs show "All" and "In" | The labels go below the word, and the buttons below the name, when there is no room |
| QA5-22, P3 | `FilterBar.tsx:16` | At 320 px "In progress" is cut by its arrow | One to a row there, or less padding |
| QA5-23, P3 | `CapturePanel.tsx:106` | Press "Add 2 cards", then Discard, and the save fails. The field is empty and the capture discarded, but the panel says "Your text is kept" | Only the failure |
| QA5-24, P3 | `src/components/memory/MemoryScreen.tsx:139`, `WordsScreen.tsx:27` | `Cmd`-click a weak deck in Memory. The new tab shows the whole list, and the next visit to English in the old tab opens at that deck, without the filters that were set | Only a plain click counts, or the deck stands in the address |
| QA5-25, P3 | `WordsScreen.tsx:131` | While searching, Order says "A to Z", but the best match comes first | "Best match first" while there is a search |

Only QA5-19 has a test.

## Requirements

- **REQ-009: met.** The gap of QA5-17 is closed.
- **REQ-025: met, with P3 left** (QA5-20 to 22). No screen reader was used.
- **REQ-027: met but for QA5-19.** Level, progress and order work together and with search and packs, and each list says how much fits.

Each state of progress means what a learner would expect. The three add up to the whole on Finnish, Words and English. A chapter that was stopped after study stays "In progress". A chapter whose cards are all put aside does too, with "0 of 0 settled", which is odd but follows the spec. An item without a level shows only under all levels.

## Attacks that found nothing

- A slow answer to an earlier filter does not replace the later one (new test).
- Back, forward and back again from an item on page two with a search and two filters: same page, same filters, focus on the same row.
- A filter changed within the pause of the typing. Letters pressed in a drop-down do not start shortcuts.
- Discard that fails while a look-up or the model is still busy: text and form come back, and what is then added is what the panel shows.

## Not checked

A screen reader, other browsers, real touch. Suspended cards were tried on whole chapters only; the unit tests cover single items. The other views and the drawer's other card types were not looked at again.

# Phase 5, recheck of QA5-01 to 15 (T5.3)

2026-12-23, late evening. Production build in the scratch folder `fresh1`, with sources equal to the working tree when the recheck began (sha1 `546fbe30…`). It holds the fixes to QA5-01 to 15 and those of the security review. Three files changed in the working tree during the recheck (`WordsScreen.tsx`, `library-service.server.ts`, `lib/shared/library.ts`). Those changes were not tested here.

## Verdict

**T5.3 cannot close yet.** No P0 and no P1 is open, and the P1 (QA5-01) is fixed. But the fixes left two P2 defects, QA5-16 and QA5-17, and each has a test that fails, so gate 2 does not pass.

| Gate | Verdict | Evidence |
|---|---|---|
| 1 Unit and linguistic suite | Pass | `pnpm check` on the build's sources: all five parts pass |
| 2 End to end | **Fail**: QA5-16, QA5-17 | The suite as it was: 103 of 103. With the 14 tests of `recheck.spec.ts`: 115 of 117 |
| 3 Accessibility | Pass | axe, Tab and layers in the same run. The new title bar of the dialogs covers no field at 1440, 720, 390 (doubled text) and 320 by 256 px |
| 4 `audit:ui` | Pass | In the same check |
| 5 Screenshots | Pass, with P3 left | 44 taken for this recheck in `qa5/shots-recheck`, 19 of them looked at. The 24 of the first round were not taken again |
| 6 Security | Pass on the three named points | No key name or provider address in 109 client files, the hostile text test passes, `drizzle-kit check` is clean |

In that second run the test for QA5-16 failed because of a mistake in its own setup, not because of the defect. It was corrected and then run six times alone: it failed each time for the defect. The whole suite was not run again after that.

## Verdict for each finding

| Id | Verdict | Seen how |
|---|---|---|
| QA5-01, P1 | **Fixed** | `attacks.spec.ts` |
| QA5-02, P2 | **Fixed** for the case described. The same thing is still possible from the drawer: QA5-16 | `attacks.spec.ts`. With saves slowed to 0.4 and 0.9 s too |
| QA5-03, P2 | **Fixed** | `attacks.spec.ts`. The question takes focus, and "Keep it" and `Esc` lose nothing |
| QA5-04, P2 | **Fixed** | `attacks.spec.ts` |
| QA5-05, P2 | **Fixed** | `attacks.spec.ts`, `recheck.spec.ts`, by eye |
| QA5-06, P3 | Partly | Both bars wrap and nothing in them is cut (`recheck.spec.ts`). With doubled text at 390 px, Settings is still 170 px too wide and Words 45 px, and the bar at the bottom takes 257 of 844 px (`AppShell.tsx`) |
| QA5-07, P3 | Partly | A failure and "Try again" come into view at 390, 320 and 720 px (`recheck.spec.ts`). At 1440 by 900 a card with a longer comparison still moves the drawer, here by 49 px, and cuts "Go over it" and Close (`Drawer.tsx:98`). The title bar that dialogs now have would settle it |
| QA5-08, P3 | **Fixed** | `recheck.spec.ts`. Three quick changes in a row also settle on the last one |
| QA5-09, P3 | **Fixed** | `recheck.spec.ts` finds two colours. Not seen by eye: the learner in the screenshots had no English |
| QA5-10, P3 | **Fixed** | By eye. Memory now says why study may bring fewer |
| QA5-11, P3 | Partly | Decks open under Words or English with the right one chosen (`recheck.spec.ts`). But the page stays at its top, and the chosen deck's list starts at 857 px of 844 on a wide window and at 1,393 px on a phone, so it looks like the plain Words page (`WordsScreen.tsx`) |
| QA5-12, P3 | Not changed, and that is right | The language of a name that the user typed is not known. A wrong `lang` would be worse than a missing hyphen |
| QA5-13, P3 | **Fixed** | `tests/ui/rest.test.ts`. Not tried in the browser again |
| QA5-14, P3 | **Fixed** | `recheck.spec.ts`, by eye |
| QA5-15, P3 | **Fixed** | Measured: the labels in the rail all start at 48 px, and the Close cross ends on the column's edge at both widths |

## New findings

| Id | Where | What I did, and what happened | What should happen |
|---|---|---|---|
| QA5-16, P2 | `src/components/remediation/Drawer.tsx:72`, `src/components/review/ReviewScreen.tsx:113` | On a card with choices, choose wrongly, say "I'm unsure of the rule", then press the digit of the right choice twice. The drawer closes, and the second press answers the next card. In five of six runs that saved an Again for a card nobody had read. The rest starts only after a digit that graded, and this one did not grade | The same rest when a card with choices appears after a digit in the drawer |
| QA5-17, P2 | `src/components/capture/CapturePanel.tsx:112`, `:170` | Change "Recognised as" and press Discard before the answer arrives. The late answer puts the discarded capture back behind the empty panel. Every new text is then refused: "That capture is no longer open. Your text is kept." It goes on until the panel is closed and opened again. Nothing is lost, and it needs a slow answer | An answer that arrives after Discard is ignored |
| QA5-18, P3 | `CapturePanel.tsx:102` | Press Discard while the model is still thinking. The empty panel says "That capture is no longer open. Your text is kept." | Nothing: the user threw it away |

A small one: the comment in `ReviewScreen.tsx` about grade keys being ignored after a choice now stands above nothing.

## REQ-009 and REQ-025

- **REQ-009: met, with one gap.** The kind can be changed and the language follows, typed text stays, and a long text is refused with its length. The gap is QA5-17.
- **REQ-025: met.** QA5-05 is fixed. The rest of QA5-06 is about the browser's text size alone. At 200% zoom and at 320 px everything works.

## Attacks on the fixes that found nothing

- Discard that fails, with and without something typed meanwhile. Text typed while cards are being saved. Discard while cards are being saved: they are added, and the panel says so.
- A late answer from the model after Discard: the new text can be looked up.
- Two presses of a grade while its save is slow.
- Tab and Shift+Tab through the long capture form in eight window sizes. On a window 400 px high one field stops 3 px under the title bar.

## Not checked

The same as in the first round. Also the working tree after the build, and the 24 screenshots, which were not repeated.

# Phase 5, the six gates (T5.1)

2026-12-23. Everything below was found on **one production build, made at 19:47** from the working tree in a scratch folder (sha1 of `src`, `scripts` and `package.json`: `ad609327…`). It does not contain the fixes that the orchestrator has made since, for the security review or for QA5-01 to 05, and those have not been audited. Temporary data only, headless Chromium, no real provider. The studied data is a made-up learner: 35 days on the full course, 3,699 reviews.

## Verdict

**T5.1 cannot close on this build: one P1 is open (QA5-01).** No P0. Four P2, ten P3. No saved review was lost in any test. One can be added that nobody meant (QA5-02).

| Gate | Verdict | Evidence |
|---|---|---|
| 1 Unit and linguistic suite | Pass | `vitest run`: 924 of 924 in 55 files. `content:check` passes |
| 2 End to end | **Fail**: six tests, five defects | Two full runs with 3 workers, both 97 passed and 6 failed of 103, in 3.3 and 2.5 minutes. Journeys (a) to (f) themselves all pass |
| 3 Accessibility | Pass for axe and keyboard, with QA5-05 open | No violation with the five tags, no exclusion, both themes. Tab, Escape and focus at 1440, 390, 320 and 720 px (200% zoom) |
| 4 `audit:ui` | Pass | 1.0 s |
| 5 Screenshots | Drift found: QA5-05 (P2) and small ones (P3) | 24 taken and each looked at, and about 100 of other states, most of them on contact sheets |
| 6 Security | The three named points pass | See below. The wider review is in `docs/security-review.md` |

The tests that fail for open defects are all in `tests/e2e/attacks.spec.ts` and carry the finding's number.

## Findings

| Id | Where | What I did, and what happened | What should happen |
|---|---|---|---|
| QA5-01, **P1** | `src/components/capture/CapturePanel.tsx:106`, `:242` | With no AI key: capture `vain`, which is taken for Finnish. Change "Recognised as" to "English expression", fill in the meaning, "Add 2 cards". The form keeps "Language: Finnish". The word is saved in the Finnish track and later asked for with "Write it in Finnish", unless the user sees and changes "Language" too. Only a changed text renews the form, not a changed kind | The user can change what was recognised (REQ-009), so the form follows. What was typed into it stays |
| QA5-02, P2 | `src/components/review/ReviewScreen.tsx:100` | Press `3` twice on a card that is followed by one with choices. The next card is there after about 12 ms, and the second press picks its third choice. If that is wrong, Again is saved and the drawer opens, for a card that was never read. Undo takes it back. Same class as QA4-02 | Digits rest for a moment when the next card changes what they mean, as they do in the drawer (REQ-001, REQ-007) |
| QA5-03, P2 | `CapturePanel.tsx:315` | Leave a capture open, open the panel elsewhere, type a sentence, press "Take up" on the open one. The sentence is gone, also from the browser's storage | Typed text is never lost without a word (REQ-009, `draft.ts:3`) |
| QA5-04, P2 | `CapturePanel.tsx:212` | Paste 20,000 characters. 5,000 stay and nothing says that three quarters are missing | Say that the text was cut, or keep it and say that it is too long |
| QA5-05, P2 | `CapturePanel.tsx:47` | Capture `sarvikuono`, `Enter`. Focus goes to the whole step, which scrolls the panel: its title, Close button and the captured word are out of view, at 1440 by 900 and at 390 by 844. On a phone no way out is in sight | The panel's top stays in view (DESIGN.md 4.5, REQ-025) |
| QA5-06, P3 | `src/components/shell/AppShell.tsx:159` | Browser text size doubled, 390 px wide: the page is 505 px wide, and "Capture" and the last tabs are cut off. At 1440 px all is well. Page zoom, which is what REQ-025 asks for, works | The two bars wrap or shorten |
| QA5-07, P3 | `src/components/remediation/Drawer.tsx:97` | At 1440 by 900 the drawer moves 14 px after the cause is chosen, which cuts "Go over it" and Close in half. On a phone (390 by 844 and 320 by 568), after a failed save, "Try again" is below the edge | Do not scroll where all fits; bring a failure into view |
| QA5-08, P3 | `src/components/settings/Import.tsx:169` | "The first row names the columns" changes only when the server has read the file again. With a large file the box looks dead | It changes at once |
| QA5-09, P3 | `src/styles/tokens.css:26` | The token for the English track is used nowhere. English bars in Memory have the Finnish colour | Use it as DESIGN.md 2.1 says, or take it out |
| QA5-10, P3 | Today and Memory | Today counts 74 due besides 18 new, Memory says "Today has 82". Siblings that are held back make the difference, and nothing says so | One number, or a word about it |
| QA5-11, P3 | `src/components/memory/MemoryScreen.tsx:131` | "Weakest areas" opens the pack "Core vocabulary" as a chapter under Finnish, though packs live under Words. The English set is the only row without a link | A link to the right section, for every row |
| QA5-12, P3 | `src/components/finnish/ChapterScreen.tsx:87` | A very long Finnish chapter name breaks inside the word without a hyphen, as the heading has no `lang`. No heading of the supplied 70 chapters or the main pages breaks inside a word | `lang` where the name is Finnish |
| QA5-13, P3 | `src/components/keys/rest.ts:4` | Hold `2` for a second on the cause. After 600 ms the repeats go into the answer field: `222222222222` | Repeats of a held key do nothing |
| QA5-14, P3 | Review | With nothing started and nothing due: "Nothing left to review now. 0 reviews done." | Say that nothing has been started |
| QA5-15, P3 | `AppShell.tsx:140` | "Shortcuts" stands 2 px right of the other labels in the rail, and the Close cross in review about 13 px inside the column's edge | On the line |

## Journeys of gate 2

Tests marked * are new in this audit.

| Journey | Proved by |
|---|---|
| (a) `Cmd+K`, enrichment, study, typed sentence upgrade | `capture.spec.ts`*: an expression, a concept with its pairs and confusion set, a Finnish word with a form that does not exist, all against a fake Messages API on 127.0.0.1 |
| (b) chapter, blocked drill, contrast drill, registers | `registers.spec.ts`* (browsing, both registers, the object tree), `contrast.spec.ts` |
| (c) wrong answer, drawer, second try, wizard | `remediation.spec.ts` |
| (d) own chapter | `own.spec.ts` |
| (e) JSON and Markdown export | `transfer.spec.ts` |
| (f) offline without keys | `offline.spec.ts`*: the network is cut for the browser and for the server |

Also new: `everywhere.spec.ts` (axe, Tab and layers where nothing looked before), `day.spec.ts` (04:00, clock changes, backlog), `speed.spec.ts`, `attacks.spec.ts`.

## Gate 6

- 109 files in the built client folder: no name of a key, no provider address, no `process.env`, no source map. `production-guard.test.ts` looks for a dummy key in them.
- The browser test for hostile text shows that it goes out as data, that nothing is saved unasked, and that markup is shown as text.
- `drizzle-kit check` is clean, and `drizzle-kit generate` finds nothing to add. That a migration keeps every schedule and log is shown by unit tests, not by hand.

## Speed (REQ-023): met

Headless Chromium at 1440 by 900 on the production build, from the key's time stamp to the frame after the change. 12,727 cards, 100,000 reviews, 1,010 cards waiting.

| 260 samples each | Median | p95 | Worst |
|---|---|---|---|
| Reveal, all | 12.5 ms | 24.7 ms | 33.8 ms |
| of these, 125 typed answers that the server checks | 23.3 ms | 27.3 ms | 33.8 ms |
| Grade to next card | 11.5 ms | 14.2 ms | 15.2 ms |

One browser and one server of mine were running, beside the user's app, the usual desktop programs and other agents. Load average about 3 on this 8 GB Mac. `speed.spec.ts` repeats it with 210 samples and passes with two other tests running.

## The fixes to QA4-01 to 14

Fixed and seen: 01 to 07, 09, 10, 12, 13. QA4-08 is settled in the spec. QA4-11 was read in the code, not seen. QA4-14: `eslint .` runs without its cache and passes. Side effects: QA5-01 is the half of QA4-01 that was left, QA5-07 comes from the fix to QA4-06, QA5-08 from QA4-07 and QA5-13 from QA4-02.

Two tests in `audit.spec.ts` failed at first because they pressed `n` in the first 20 ms after loading, before the page listens. They now wait until it does. No assertion was changed.

## Attacks that found nothing

- Back and forward, also with the drawer open. Two windows on one card, also with the drawer open. A server killed during a grade.
- 03:59 and 04:01 on an ordinary night and on both nights when the clocks change, with undo across the boundary.
- 41 overdue cards hold new ones back, 40 do not. 1,010 waiting cards open in 0.2 s.
- An empty database. Decomposed letters in capture, search and answers. A card suspended while it is on screen. Reduced motion: nothing moves.

A chapter cannot be deleted in this version, so "deleted while it is studied" could not be tried as written. The suspended card stands in for it.

## Requirements

"Unit" means the tests named after the requirement, all of which passed.

| REQ | Result |
|---|---|
| 001 | Proved: unit, `reviews-are-kept`, `study`, `day`. QA5-02 adds a grade nobody meant |
| 002 | Proved: unit, `study`, `reviews-are-kept`, `leaving`, `contrast` |
| 003 | Proved: unit (`memory`, `phase4`). The page was seen by hand |
| 004 | Proved: unit (`queue`, `due`), `day` |
| 005 | Proved: unit, `contrast`, `own` |
| 006 | Proved: `modes`, `private`, unit |
| 007 | Proved: `remediation`, `everywhere`, `attacks`, unit |
| 008 | Proved: `remediation`, `audit`, unit |
| 009 | **Not met: QA5-01, 03, 04.** The rest is proved by `capture` and unit, with a fake model |
| 010 | Proved: unit, `study`, `attacks` |
| 011 | Proved: `registers`, `modes`, unit. Not heard |
| 012 | Proved: `own`, `course`, unit |
| 013 | Proved: unit. A fit on 3,431 usable reviews was seen by hand; it advised keeping the current weights |
| 014 | Proved: `transfer`, unit. Not tried in Anki itself |
| 015 | Proved: `offline`, `modes`, unit |
| 016 | Proved: `capture`, unit |
| 017 | Proved: `everywhere`, `study`, `registers`, unit |
| 018 | Proved: `everywhere`, `study`, unit |
| 019 | Proved: `private`, `offline`, unit. Not judged here beyond that: see the security review |
| 020 | Proved: `reviews-are-kept`, `transfer`, unit. The code has changed since this build |
| 021 | Proved: unit (`fetch-link`) only |
| 022 | Proved: content tests, unit. Marking a doubt seen by hand |
| 023 | Proved: `speed`, measured above |
| 024 | Proved: `reviews-are-kept`, `day`, unit |
| 025 | **Not met in one place: QA5-05.** Otherwise proved by the two `accessible` files, `everywhere` and `capture`. No screen reader was used |
| 026 | Proved: `content:check`, content tests |

## The specs

- The coverage table names only a benchmark for REQ-023. It can now name `speed.spec.ts`.
- REQ-009 sets no upper limit for a captured text. The code has 5,000 characters.

## The tests

A test server now stops within a second when the runner that started it is gone (`clock.ts`), and when it fails to start (`helpers.ts`). Before that, a run that was cut off left its servers behind. Proved by killing a runner.

## Not checked

A screen reader, real sound, a real phone, browsers other than Chromium, a real AI or speech provider, Anki desktop, a full disk, and the build with the fixes made after 19:47.

# Phase 4 (T4.9)

2026-12-23. Production builds of the working tree in a scratch folder, temporary data only, headless Chromium with no AI or speech key. Studied data came from `tests/e2e/lived.ts`: a made-up learner over 28 days (about 600 reviews), and over 35 days on the full course (1,702 reviews).

## Verdict

**After the fixes (written by the orchestrator, 2026-12-23): all 14 findings are fixed.** Browser suite 67 of 67 in 1.8 minutes with 3 workers, unit tests 876, the guard tests against the build 74 of 74, lint, types, interface audit and content check clean. The auditor's own tests cover QA4-01 to 06, unit tests QA4-07 and QA4-11. QA4-08 is settled in the spec: a reload is not a skip. QA4-09, 10, 12, 13 and 14 were changed and not looked at again by the auditor.

As the auditor left it: **T4.9 cannot close: one P1 is open (QA4-01).** No P0. Five P2, eight P3.

No review was lost in any test. Blocks, drills, the drawer, undo, the wizard, own chapters, export, import, backup and restore do what the specs say, apart from the findings below.

Browser suite: **59 passed, 8 failed**, 67 tests. All eight failures are open findings: six tests in `audit.spec.ts`, written to fail until QA4-01, 02, 03, 05 and 06 are fixed, and `accessible-studied.spec.ts` in both themes for QA4-04.

## Findings

| Id | Where | What was done and what happened | What should happen |
|---|---|---|---|
| QA4-01, **P1** | `src/components/capture/CapturePanel.tsx:102` | With no AI key: capture `sarvikuno`, `Enter`, see the typo, correct it to `sarvikuono` in the top field, `Enter`, fill in the meaning, "Add 2 cards". The form below still says `sarvikuno`, and that is what is saved. The same happens with a wholly different text: the old word stands under the new one, also after a reload. `lookUp` clears `edits` but keeps `manual` | The form follows the text that was looked up (REQ-009) |
| QA4-02, P2 | `src/components/remediation/Drawer.tsx:62` | On a card with choices, press `1` or `2` twice for the cause. The second press answers the card: "That differs from the expected answer". If that choice is the right one, the drawer closes with an answer nobody gave. Digits rest 600 ms after opening, but not after the cause | The same rest after the cause is chosen (REQ-007) |
| QA4-03, P2 | `src/components/leeches/LeechScreen.tsx:92` | In the wizard, press `2` or `3` twice. The second press is typed into the form: "Type the missing word2", or `3` as the personal example | The second press does nothing (REQ-008) |
| QA4-04, P2 | `src/components/finnish/ChapterScreen.tsx:87` | Name a chapter `Kolmivaihekilowattituntimittari ja muita pitkiä sanoja` and open it at 320 px. The page is 373 px wide and scrolls sideways. The heading has no `lang` and no wrapping rule | No sideways scrolling at 320 px (REQ-025) |
| QA4-05, P2 | `src/components/capture/CapturePanel.tsx:308` | Leave a capture open, open the panel in another browser at 390 px. "Take up" and "Discard" stand beside the text, which is cut short: "Olen miettinyt pitkään sitä, ..." | Below 640 px the row stacks, buttons 12 px under the text (DESIGN.md 5) |
| QA4-06, P2 | `src/components/remediation/Drawer.tsx:92` | At 390 by 844, and at 200% zoom, answer a typed card wrongly and choose "I'm unsure of the rule". The field comes to rest on the lower edge with its outline cut, and "Check", "Skip this step" and "Undo" are out of sight | The field with its whole outline and its button in view (DESIGN.md 5, Focus) |
| QA4-07, P3 | `src/db/import.server.ts:686` | A CSV with the header `finnish;english` gets the card "finnish / english". Only headers such as `front`, `word`, `back` and `meaning` are known, and the preview offers no way to leave the first row out. REQ-014 says nothing about headers | A choice "The first row is a header" |
| QA4-08, P3 | `src/components/review/useReview.ts:170` | Reload with the drawer open. The Again is saved and the card comes back, but no row says that the step was not done | REQ-007: "the skip is recorded". Or say in the spec that a reload is not a skip |
| QA4-09, P3 | `src/components/remediation/Compare.tsx:30` | After a wrong choice, letters of unrelated words are compared: "State" and "Inside" are underlined as `Stat` and `Insid`, and a screen reader hears "marked: Stat" | The two choices, without marked letters |
| QA4-10, P3 | `src/components/remediation/Drawer.tsx:150` | In the dark theme the chosen cause can hardly be told from the other one. "Noted." below it helps | A visible difference in both themes |
| QA4-11, P3 | `src/components/memory/figures.ts:99` | "At 0.78, about 1 reviews a day" | "about 1 review a day" |
| QA4-12, P3 | `src/components/settings/words.ts:10` | "587 usable reviews", then "the latest 104 reviews, which were not used for fitting (418 were)". That makes 522, and nothing explains the other 65 | One number, or a word about the difference |
| QA4-13, P3 | `src/components/memory/Charts.tsx:63` | The label "recalled" starts about 10 px left of the text column, at every width | On the left edge of the column |
| QA4-14, P3 | `package.json:23` | `pnpm lint` fails on `src/routes/export.$format.ts:6` with a type error. `eslint .` without `--cache` passes. The cache keeps results that depend on other files | No cache for rules that read types |

A comment in `src/components/memory/figures.ts:54` calls 21 days "settled". Settled is an `S90` of 3 days or more.

## Questions that were asked

- **Target size, axe.** A limit of the rule, not a defect, as A-04 decided. axe measures only the part of a control that a fixed bar leaves uncovered. `clean.ts` now lets axe look at a window as tall as the page, where no exclusion is needed, and a second check scrolls to each control and fails if one stays covered. Neither finds anything, in both themes, at 1440 and 390 px.
- **Rows with buttons.** Measured at 390, 660 and 1440 px on Today, Settings, English and an item's page; looked at in the dialogs for items and sets. Only QA4-05 breaks the rule.
- **Drop-downs.** Every one is `Select`. There is no other `<select>` in `src`.
- **A drill from a set of one's own** works and alternates its two chapters.
- **Restore during a download.** With a 6.9 MB export held open, the dialog says "Restoring. Keep this window open." and after 30 s "Something is still reading or writing your data, such as a download." Nothing changed, and a second try succeeded. Other requests wait too: one took 28 s.
- **200% zoom.** Nothing scrolls sideways. Review, drawer, Today, capture, Memory, restore and wizard were looked at; only QA4-06 shows.
- **The line about slipping cards** on the finished screen was seen in both themes and used by touch.

## Also checked

- Retention: limits, the warning above 0.92, the sentence below 0.80, a comma as the decimal sign.
- Fitted weights used and taken back: due dates stayed, and the memory state came back exactly.
- Memory: cards seen and reviews in the next 30 days agree with the database. Lapses and calibration were not counted again.
- Focus after the restore dialog, a fit, saving retention and suspending a card.

## The specs

- REQ-012 makes the cards of an own chapter available to contrast drills "at once". REQ-005 asks for 3 settled cards in each of two chapters first. Both cannot hold; the app follows REQ-005.
- REQ-007 speaks of a wrong typed answer only. The app does the same for a wrong choice (D15).
- DESIGN.md 4.1 shows "Object cases, step 2" under "Acquiring now". Nothing implements the step.

## The tests

Journeys (b) to (e) are in `contrast`, `remediation`, `own` and `transfer.spec.ts`, the six modes in `modes.spec.ts`, axe and widths in the two `accessible` files. The app was broken in 20 places in four builds, and every new test failed at least once. Four breaks went unnoticed at first. One showed a gap: an answer leaked beside the choices of a decision card. The test now finds it. The other three did not change what the test looks at, and were replaced by breaks that do.

The suite takes 101 s with 4 workers and traces off, 118 s with traces, on a busy machine. The aim was 90 s. The failing tests wait for their time limits, so it will be a little faster once they pass.

`pnpm test:e2e` was not run: `playwright.config.ts` still starts a server on port 4320 with one worker. The figures come from a scratch configuration.

## Not checked

A screen reader, sound, a real phone, browsers other than Chromium, features that need an AI key, a file imported into Anki desktop (T4.8), a restore interrupted halfway from the interface, and the speed limits of REQ-023.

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
