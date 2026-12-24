# Vire requirements

Status: approved at Gate 1 on 2026-12-23.

Written in EARS form. REQ-001 to REQ-017 carry the brief's intent, tightened until each can be tested. REQ-018 onwards were added because the brief implies them or research showed a gap. Lines marked **Changed** differ from the brief and need your agreement.

## Definitions

| Term | Meaning |
|---|---|
| `S90` | Days until predicted recall falls to 90%: `model.nextInterval(state, 0.9)`. The one measure used wherever the brief says "stability" with a number of days. |
| Successful recall | A grade of Hard, Good or Easy, except a Hard that replaced Again because the user called it a slip. |
| Study day | 04:00 to 04:00 local time. A session keeps the study day it started on, and every log row stores its study day, so neither a late session nor a change of time zone splits it. |
| Due | A card in a learning or relearning step is due at its exact time. A card in the review state is due from the start of the study day its due time falls in, so an evening review does not push the next one to the following evening. |
| Note, card | A note is one thing to learn. A card is one way of testing it. Cards of one note are siblings. |
| Acquisition | A card that has been seen and is not yet settled. |
| Settled | A card with `S90` of at least 3 days **and** successful recalls on at least 2 different study days. **Changed on 2026-12-24:** one Easy at the first sight used to be enough. |
| Profile | One course with a history of its own, in a database of its own. One profile is in use at a time. |
| Generation | The number of a profile's database file. A clean reset or a promotion makes the next one; it never overwrites. |
| Study epoch | The time between two memory resets. Exactly one is open. Statistics, the queue and the optimiser look at the open one only. |
| Confusion set | A named group of notes or chapters that learners mix up, such as partitive and total object. |
| Lapse | Again on a card that was in the review state, as counted by ts-fsrs. |
| Miss | A lapse, or a slip on a card in the review state. Leeches are counted in misses. |

**Changed: why `S90`.** The brief sets limits at 3 and 21 days of "stability". FSRS-7 keeps two memory traces, and its raw `stability` no longer means days to 90% recall. Measured with default weights: after Good, Good the raw value is 10.9 but 90% recall is 26.2 days away. After Again, Good, Good it is 0.90 against 0.18.

**Changed: why "2 study days".** The brief says 2 successful recalls. With a 10-minute learning step, both can happen in one sitting, which would end blocked practice after ten minutes.

## Memory

### REQ-001 Scheduling engine (ubiquitous)
The scheduler SHALL compute difficulty, both stability traces, retrievability and the next due time with ts-fsrs v6 and the FSRS-7 model, without mutating its input, and SHALL append one row to `review_logs` for every grade.

- A card stored and loaded again gives the same preview and review results as the original.
- The card update and its log row are saved together or not at all.
- The log keeps the state before the review, the grade, the time, the answer time and the versions of the weights and settings used.
- No interval is longer than the maximum, 365 days by default. **Changed:** added, because at a desired retention of 0.75 the third Good gives an interval of 6,521 days.
- WHILE no personal weights are in use, the first gap SHALL be at most 1 day after Good and 4 days after Easy (REQ-6201), and each later gap of a card in the review state SHALL be at most 5 times the days it has waited after Good, 7 times after Easy and 2.5 times after Hard, rounded to whole days. Good every time then gives 1, 5, 25 and 125 days instead of 1, 23, 83 and 265. Added on 2026-12-24, chosen by the user from a comparison: about 5% more reviews.
- The limit never makes a gap shorter than the one the card had. A review before the due day counts only the days that have passed, so several in a row cannot get round it. It changes the date and not the memory state. Keeping two cards of one note apart (REQ-6204) may still move a date by some days.

### REQ-002 Undo (event)
WHEN the user presses `Z` outside a text field, or `Cmd/Ctrl+Z` outside a text field or in an answer field nothing has been typed into, in a study session, the scheduler SHALL restore the card's exact previous state with `rollback()`, mark the log row as rolled back, and show that card again.

- Repeating it steps back to the start of the session.
- Leaving or reloading while a grade or undo is unsaved never drops it without a word: leaving waits for the save, and a failed one stays on screen. After a failure the user can still leave, once they have confirmed that it may not be saved.
- The newest grade is the last one saved, whatever the clock says.
- Undo applies only to the card's newest grade. If the card has been graded elsewhere since, it is refused and the card reloaded.
- If personal weights changed after that grade, the state is rebuilt from the log instead of restored.
- Rolled-back rows remain in the table and are left out of statistics and optimisation.
- Undo also reverses a leech tag caused by that grade. Siblings need no special handling, because holds are worked out from log rows that are not rolled back.

### REQ-003 Desired retention (event)
WHEN the user changes desired retention, the settings SHALL limit it to 0.75 to 0.96 (0.90 by default), show a simulated number of reviews per day for the next 90 days before saving, and show a warning above 0.92.

- The simulation uses the user's real cards, new-card limit and current weights.
- Below 0.80 it says how long the resulting intervals become with personal weights, and otherwise, as the growth limit then sets most gaps, that hard cards wait longer. **Changed:** added, for the reason under REQ-001.
- The new value applies from each card's next review. Existing due dates move only if the user asks for that.

### REQ-004 Siblings and dispersion (state)
WHILE building a day's queue, the queue builder SHALL skip any card whose note already has another card in the queue or graded that study day, and use fuzzing that gives the same result for the same card and review count.

- The rule is the same for due cards, new cards and contrast drills.
- Repeats of the same card within its learning steps are allowed.
- If several siblings are due, the one with the lowest predicted recall is chosen.

### REQ-005 Blocked, then interleaved (event)
WHEN a chapter has cards in Acquisition, the study engine SHALL present them, due or new, in blocks of up to 8 cards from that chapter alone, before any mixed review.
WHEN at least 2 chapters in a confusion set each have at least 3 settled cards, the engine SHALL offer contrast drills that mix them, with no two cards in a row from the same chapter where the set allows it.

- A drill is made of settled cards from the set whose note has not been graded that study day, due cards first. It needs at least 6 cards. Its grades are ordinary reviews and do reschedule, which FSRS allows because it uses the time that actually passed.
- A drill has at most 20 cards. A set's first drill holds cards from at least 2 chapters.
- A drill never says which chapter a card comes from until it is revealed.
- If settled cards lapse until the condition no longer holds, the drill stays available and blocked practice of the lapsed cards returns.

### REQ-007 Remediation (event)
WHEN the user presses Again or submits a wrong typed answer, the study view SHALL open the remediation drawer with: the choice between slip and rule gap; a character and morpheme comparison that names the error where it can (gradation, case, ending, vowel harmony, length, collocation); a rule note of 2 to 3 sentences with one contrasting pair; and a field for a corrected answer.

- The grade saved is Again. **Changed:** if the user chooses "slip" on a typed answer, it is replaced by Hard, using the same mechanism as undo. A slip does not count towards settling a card, and does count towards a leech, so calling everything a slip hides nothing.
- The corrected answer is recorded but is not a review and does not change scheduling.
- "My answer was right" takes the grade back and leaves the grading to the user (D15).
- A wrong choice on a card with options counts as a wrong typed answer here, except that a slip leaves its grade as it is.
- Reloading or closing the window with the drawer open keeps the grade and records no step.
- The step can be skipped, and the skip is recorded. **Changed:** the brief makes it compulsory; without a way out, a faulty card would block the session.
- A slip on a card without a typed answer is recorded and leaves the grade as it is.
- With no rule note on the card, the drawer shows the chapter's note, or only the comparison. It never calls a model during study.
- **Added on 2026-12-24 (R7.3.4):** after a gap in the rule, where the chapter names the section that explains the item, the drawer links to it, and the way back leads to the same card. After the corrected answer comes a new sentence with the same rule, never the card itself. When 3 or more different cards of the section were missed in the last 14 days, in the current study epoch, not undone and not called slips, it offers up to 5 sentences. A card is used for this only if its item rests for at least 7 more days. None of it is a review or is stored.

### REQ-008 Leeches (event)
WHEN a card has at least 5 misses and an `S90` under 21 days, the scheduler SHALL tag it as a leech, and the app SHALL offer the reformulation wizard at the end of the session or from Memory.

- Choices: split into simpler cards, add a contrasting cue, attach a personal example, suspend.
- All four work by hand without an AI key. AI suggestions are drafts to edit.
- Reformulating sets the count back to zero, and from then on the card is flagged after 3 misses.
- Memory lists the suspended cards. Each can be brought back from there or from its item, with the schedule it had. A card that left the course in an update is not listed and cannot be brought back.

### REQ-013 Personal optimisation (event)
WHEN there are at least 300 usable reviews, again at 1,000, and then after each further 1,000, Memory settings SHALL offer to fit personal weights, and SHALL show log loss and RMSE for the current and the fitted weights before anything is saved.

- Usable means not rolled back, and belonging to a card reviewed on at least 2 study days.
- **Changed:** both sets are measured on the latest 20% of reviews, which are not used for fitting. Measured on its own training data, a fit always looks better.
- If the fitted weights are not better, the app says so and recommends keeping the current ones.
- Saving rebuilds each card's memory state by replaying its log without the rolled-back rows, in one transaction, after a backup. A card graded while this was being worked out is computed again. Due dates move only if the user asks, as in REQ-003. Earlier weights can be restored.

## Studying

### REQ-006 Answers held back; six modes (event)
WHEN a card is shown in any mode, the study view SHALL keep the answer and explanation out of the page, including the accessibility tree, until the user submits an answer or reveals it.

Modes: (1) flip card, (2) typed cloze or inflection, (3) register switch between standard and spoken, (4) minimal pairs by ear, (5) decision tree or rection, (6) English sentence upgrade and collocation.

- The answer may already be in memory, so that revealing it is instant. It must not be rendered, hidden with CSS, or present in a label.
- In mode 6, where many answers can be right, the user compares with model answers and grades themself.
- Mode 4 without playable audio falls back to another mode for that note.

### REQ-010 Checking Finnish answers (event)
WHEN a typed Finnish answer is checked, or generated Finnish is validated, the language service SHALL accept the card's listed answers and any form the local analyser reads as the same lemma with the same grammatical features, and SHALL use curated rules for spoken forms.

- A card can list forms to reject. These win over the analyser. Example: `tavaan` is a real first person form of `tavata` in the sense 'spell out', but a card about 'meet' needs `tapaan`.
- Existing as a word is not enough. `ovia` is a word, but the wrong answer when the partitive singular `ovea` is asked for.
- `ä` and `a`, and `ö` and `o`, are different letters. If they are the only difference, the drawer says so.
- Case, outer spaces and final punctuation are ignored. Unicode is normalised to NFC.
- If the analyser cannot load, listed answers still work.
- When the user changes a card's answer, the old base word, grammar and rejected forms go with it. The accepted list starts again from the new answer, unless the user has changed the list too: then it is taken as written. A form the user adds to the list is no longer rejected.

### REQ-011 Registers and audio (event)
WHEN a Finnish card or example is on screen, the app SHALL switch between standard and spoken with `R`, and play audio with `A` at normal speed and `Shift+A` at 0.80.

- The Tampere and Häme notes appear only when turned on in settings, and are marked as for listening.
- Spoken audio is always made from the spoken spelling.
- Before reveal, `R` and `A` do nothing if they would give the answer away.
- WHERE an English item has a region, its text SHALL be read in that accent: American, Australian or British. Without one it is British (R7.1.7).
- "Slow" is a separately generated recording where the voice supports it, and otherwise slowed playback that keeps the pitch.

### REQ-017 Keyboard (ubiquitous)
Every main action SHALL work from the keyboard alone, with the keys in `DESIGN.md` section 7 and a visible focus indicator.

### REQ-018 Shortcuts that do not misfire (state) — added
WHILE focus is in a text field or an input method is composing, single-character shortcuts SHALL do nothing. The user SHALL be able to turn single-character shortcuts off (WCAG 2.1.4, level A).

## Content and capture

### REQ-009 Capture (event)
WHEN the user submits a phrase, sentence, Finnish word, grammar concept or link in Quick Capture, the capture service SHALL look for duplicates first, then return checked linguistic detail and 2 to 5 editable cards, which are saved only when the user accepts them.

- A Finnish word gets: lemma, part of speech, estimated level, inflection forms, a standard and a spoken sentence, and an English gloss with its nuance.
- An English item gets: meaning and nuance, how strong or certain it is, register, 2 to 4 natural collocations, and at least one near-synonym with the difference explained. Its cards include a sentence upgrade or a controlled variation.
- A concept gets: a note of at most 150 words, 2 contrasting pairs, and its likely confusion set.
- At least 2 cards ask the user to produce language, not only recognise it.
- Duplicate search works offline: exact, by lemma, and by similarity of text. **Changed:** meaning-based search through embeddings is used only when a provider that offers it is set up.
- The user sees what kind of input was recognised and can change it. The language of the cards follows, and what the user typed stays. **Added.**
- A text of more than 5,000 characters is kept in the field and refused with its length, never cut. Taking up an open capture asks first if it would replace typed text. **Added.**
- Finnish forms from a model go through the analyser. Those that fail are marked and not selected by default.
- A failed or cancelled request keeps the typed text.
- With no AI key, the same panel offers manual entry.

### REQ-012 Own chapters and decks (event)
WHEN the user creates a chapter, concept or deck, the app SHALL store it in the same tables as the supplied content and make its cards available to scheduling and search at once, and to contrast drills as soon as REQ-005 allows.

- Supplied content can be edited. A later content update never overwrites the user's edits; it offers them side by side.
- A card that the user deleted SHALL stay deleted when a content update changes its item. Added on 2026-12-24.
- WHEN the user edits an item, each of its cards whose question and answer are both the item's own text (the word, its spoken form and its meaning, or the same three of one example) SHALL change with it, together with examples and notes that a card copied from the item. Its schedule and history stay. A card with wording of its own, such as a sentence with a gap, stays as it is, and the page SHALL say how many cards changed and how many to check. Added on 2026-12-24.

### REQ-027 Filters in the long lists (event) — added on 2026-12-23
WHEN the user sets a level, a progress, an order or a reading on Finnish, Words or Decks, the list SHALL show only what fits all of them, say how much that is, and keep the choice until the app is reloaded.

- Level: A1 to C2. What has no level shows only under all levels.
- Progress puts every chapter and item in exactly one of three: not started or not seen; in progress; settled, when everything studied in it has left Acquisition.
- Order: as in the course or by the alphabet, or recently seen first, with the study day it was last reviewed. What has never been seen comes after, in the usual order.
- A search puts the best match first unless recently seen first is chosen. A page that study or a filter has emptied gives way to the last one there is.
- Reading: not read yet, or in doubt (R7.2.4). On Finnish it shows the chapters that hold at least one such item.
- Filters work together with search and with a shown pack, and one button takes them all off.
- On Decks there are three more: region, rudeness and how common an item is (R7.1.5). "Safe at work" leaves out what is mildly rude or worse, and what nobody has judged: items of the user's own, and an edited item whose newer supplied version the user declined. While such a version waits, its region, rudeness and tier count. A deck of the user's own does not show the three.
- A pack opens with its introduction and its first 50 items, never with all of them.
- On a phone one button opens the drop-downs, and says how many are set when they are closed (R7.1.6). The first chapter, and the first word of an open pack, are then in view at 390px without scrolling.

### REQ-016 Hostile text (unwanted behaviour)
IF captured or fetched text contains instructions aimed at a model, THEN the extraction service SHALL still treat it only as text to analyse.

- The text goes in a delimited data block, never in the instructions, and the call has no tools.
- Output is validated against its schema, length limits apply, and it is shown as plain text, never as HTML.
- Delimiting lowers the risk but does not remove it. The protection that holds is that the call cannot do anything and the user approves every card.

### REQ-021 Importing from a link (event) — added
WHEN the user gives a link, the server SHALL fetch only `http` and `https` addresses that resolve to public hosts, check every redirect the same way, and stop at 2 MB or 10 seconds.

### REQ-022 Honest content (ubiquitous) — added
Every supplied item SHALL carry its source, its licence and a review status, and the app SHALL let the user mark an item as doubtful during study.

- CEFR levels on vocabulary are editorial estimates and are labelled that way in the item's details.
- Marked items are listed in one place, and can be exported.
- A new item is `needs-review` until `curriculum/reading-log.txt` holds a reading by a person who speaks the language. Another AI reading does not change that (R7.2.4). What an AI read before Phase 7.2 stays `reviewed`, and the app says that no person has checked it.
- An item that has not been read is not the same as one in doubt. Only the second, where the user, the author or a reader has a question, stands under "Doubtful items".
- WHEN only the reading of an item changes, THE SYSTEM SHALL keep its cards and schedules, and offer no new version of it to a user who has edited it.
- An edit takes the word of the person who read the item off it.

### REQ-029 Teaching pictures (ubiquitous) — added on 2026-12-24
Where a picture makes a supplied word clearer, the app SHALL show it beside the answer and on the word's own page.

- A picture beside a word SHALL NOT be in the page before the answer is revealed. During study it belongs to the answer (REQ-006).
- Beside the word it only repeats what the text says, so it is hidden from screen readers.
- **A picture can be the question** (since Phase 7.2). It then stands above the gap from the start, and is not shown again beside the answer. IF a picture is the question, THEN it SHALL have an English description for screen readers, which SHALL NOT hold the Finnish word. If the picture cannot be loaded, the description is shown in its place.
- Only a picture that can be named without its word may be a question. The candidates are shown to the user on a sheet, and one that is not clear is dropped.
- Pictures are part of the app: they work offline and nothing is loaded from the internet. They have a light and a dark form, and do not move.
- `content:check` fails if an item names a picture that does not exist, or a picture has no description, holds a colour of its own, or holds anything but shapes.
- WHEN the user changes the word of an item, its picture SHALL go, because it may no longer fit.
- A card that asked with that picture then asks by the meaning. The same holds WHEN the user changes the answer of such a card.
- Adding a picture to an item changes no card and no schedule.
- No pictures for abstract words, grammar concepts or English slang.

### REQ-034 Conversations (ubiquitous) — added on 2026-12-24
The app SHALL offer short everyday conversations of 3 or 4 turns, in which one turn is left for the learner.

- The card shows the turns before the open one, and says in English what the learner wants to say. The open turn and all that follows it are held back until the answer is shown (REQ-006).
- Many answers can be right, so nothing is checked: the learner compares with 2 to 4 good answers and grades, as in mode 6.
- Every turn and every good answer has its written form, its spoken form and its English. The conversation starts in its spoken form, and `R` shows the written one, before the answer too.
- Every line can be played, always from the spoken spelling (REQ-011). Nothing plays by itself.

### REQ-035 Exercises inside a chapter (event) — added on 2026-12-24
WHEN the learner answers an exercise on a chapter page, the app SHALL say at once whether it is right and why, and SHALL change no card, log, session, date or epoch.

- Two kinds: a gap to fill, and a sentence to build from pieces, some of which are base words that need a form (R7.3.1, R7.3.3).
- Forms are checked as on a typed card (REQ-010). A right order is one that the exercise lists. Finnish order is free, so an order that is not listed is called unknown, not wrong, and one that says something else gets its meaning.
- Nothing on the page gives an answer away before it is asked for (REQ-006). No points and no praise.
- Each section can name the items it explains, so that a mistake can lead to it (R7.3.4).
- The sentences follow REQ-022: until a person has read them, the page says so.

### REQ-036 Practice of one chapter or pack (event) — added on 2026-12-24
WHEN the learner practises one chapter or pack, the app SHALL either study it with the schedule, or drill it without touching the schedule, and SHALL say which.

- With the schedule: grades are ordinary reviews (REQ-001, REQ-002). A chapter or pack that is not started is started by it. The number of new cards is chosen there, apart from the daily limit (REQ-024).
- A drill, and the audio drill, write only to `practice_logs`, which is append-only like `review_logs`. No card, review log, date or epoch changes.
- In a drill a wrong answer stays on screen beside the right one, and Again is only suggested. The card comes back three cards later. No panel asks for a cause.
- The audio drill asks only what makes sense without looking. A listening or choice card is asked by its meaning, or left out.
- A card can be buried until another study day. Its schedule does not change, and a memory reset takes the bury away.

### REQ-037 New items are taught first (state) — added on 2026-12-24
WHILE "Introduce new items before testing" is on, the app SHALL show each new item, in groups of 3 or 4, before it asks for it.

- Showing an item writes no review. Drills and contrast drills show nothing first.
- Finnish and English still take turns of several cards, and an item is never asked before its group is shown.
- A word or phrase of up to four words has a written pronunciation. It is never shown where it would give an answer away (REQ-006).

### REQ-038 Exam plan (state) — added on 2026-12-24
WHILE an exam date is set, the app SHALL show the new cards a day that finish the chosen cards 14 days before it, and the recall predicted for that day.

- It only informs: it changes no limit and no date. In the last 14 days it says that new cards can wait, and after the day it is gone.

### REQ-026 Supplied curriculum (ubiquitous) — added
The app SHALL come with the chapters, vocabulary packs and English set listed in the content manifest in `specs/tasks.md`, covering all seven Finnish grammar domains and the levels stated there.

- `content:check` fails if a domain, pack or count in the manifest is missing.
- Every Finnish word, and every chapter example where the registers differ, has a standard and a spoken form.
- Each chapter has at least 6 notes, so that a block can be filled although siblings are held back.
- Words lists Finnish only. Decks holds the English packs, and what the user adds besides Finnish (changed on 2026-12-24 at the user's request; the section was called English).
- Slang is marked with where it is said, how rude it is and, for the newest, that it may date.
- Supplied Finnish vocabulary stops at B2 (C1 for spoken Finnish), as in the brief's list of packs. Grammar goes to C2. Words above that come from the user's own capture.

## Data and operation

### REQ-014 Export and import (ubiquitous)
The app SHALL export everything the user has made or done as JSON, notes and chapters as Markdown, and cards in a form Anki can import, and SHALL import CSV files and decks exported from Anki as text.

- **Changed:** `.apkg` files are not read in version 1. They are archives holding a stranger's database, and Anki can export any deck as text.

- The JSON export holds every table except the search indexes and the audio cache, which can be rebuilt. Imported into an empty database, it gives the same rows back, including schedules, logs, study epochs, weights and settings.
- Study epochs stay apart. WHEN a file is imported where reviews exist, the reviews of its current epoch SHALL join the current one here, and those of its past epochs SHALL go to past epochs, so a memory reset on either side still holds. Exactly one epoch is open afterwards. IF the file was made before epochs were exported, THEN they are worked out from its reviews. Added on 2026-12-24.
- Text that a spreadsheet would run as a formula is escaped in CSV.
- Undoing an import takes away only what that import added. The course that was here before stays, and so does every review. Importing the same file again brings back what the undo took away, but not what the user deleted. Added on 2026-12-24.
- Files up to 100 million characters are read, which is about 140,000 reviews. A longer history moves as a backup copy with `pnpm restore`.
- An import leaves the settings as they are, unless nothing has been studied or made here yet. It then says that the file's settings and started chapters take their place.
- An import only adds. Items that already exist are skipped, never updated. A card that exists here but has never been studied takes over its history from the file, so that moving to another computer loses nothing. Replacing everything is what Restore is for.
- Two files help to make one that fits: instructions for any AI the user chooses, to turn the user's own file into a CSV for Vire, and a template to fill in by hand. The app itself sends nothing to an AI for this.
- A CSV file whose first row names `word` and `meaning` may also have `level`, `note`, `example`, `spoken example` and `example meaning`, in any order. They become the card's level, note and example. A level such as `B1` alone counts as B1.1. IF one of these cannot be used, THEN the row is added without it and the preview says so. The two sides may be swapped in the preview, and the rest comes along. Rows whose word starts with `#` are left out and counted in the preview, and rows a spreadsheet left empty are ignored.
- An import checks the whole file first, shows what it will add and skip, and then runs in one transaction.
- An import SHALL NOT take a file's word that a person has read an item. The mark stays only where the course on this machine holds the same item with the same mark (R7.2.4). Added on 2026-12-24.

### REQ-015 Offline and without keys (unwanted behaviour)
IF there is no API key, or no network, THEN the app SHALL keep study, manual editing, supplied content, search, answer checking and saved audio working, with no error shown for things the user did not ask for.

- Playback tries the saved recording, then the local voice, then the browser's voice, and says when it is using the last.

### REQ-019 Private by default (ubiquitous) — added
The server SHALL listen on `127.0.0.1` only, SHALL refuse requests whose `Host` or `Origin` is not its own or that come from another site or local app, and SHALL never send an API key to the browser. The one address it can be told to accept as its own is that of REQ-028.

- Exception: the app's own scripts, styles and fonts under `/assets/`, its icons and its manifest are served without the check. They hold no data and no keys.
- Keys appear in no log and no export. Captured text appears in no log; the JSON export holds it, as REQ-014 asks. Tests look for a dummy key in client files, logs and exports.
- Only `pnpm start`, the restore command and `pnpm phone` (which touches `access.json` alone) open the real data folder. Development and tests use their own, and fail if pointed at it.

### REQ-028 Use from another device (state) — added on 2026-12-24
WHILE access from other devices is on, the server SHALL answer nothing but its sign-in page, on every address, and read no body but the sign-in form's, until the password has been given; and it SHALL accept one outside address, over HTTPS, passed on by a proxy on the same machine.

- Off by default. `pnpm phone on <address>` turns it on and asks for a password of at least 12 characters, typed by the user on the machine itself. It cannot be turned on from the interface.
- The machine itself signs in too. A request passed on by a proxy can claim to be local, so being local proves nothing.
- With access off, a request for the local address that carries a proxy's headers is refused.
- Of the password only a salted scrypt hash is kept, and of a session only a SHA-256 hash, in `access.json`, readable by the user alone. Neither is in the database, a backup, an export or a log.
- A session lasts 30 days. Settings can end this one or all of them, and a new password ends all.
- After 5 wrong passwords in 15 minutes, no password is looked at until the time is over. Devices that are signed in are not affected.
- IF `access.json` exists but cannot be read, THEN every request is refused.

### REQ-020 Backups (event) — added
WHEN the app starts or first writes on a new study day, and before any migration, import, change of weights or restore, it SHALL save a verified copy of the database, keeping the last 14 daily copies and every pre-change copy from the last 90 days.

- A copy counts as verified when it opens, passes the integrity check, and has the same number of log rows and the same newest review as the live database.
- A copy is also refreshed when the app closes normally. No copy is ever replaced by one with fewer reviews.
- IF the database is missing but copies or replaced files exist, THEN the app SHALL NOT start empty. It says so and gives the restore command. The same goes for a damaged database.
- Each profile has copies of its own. A list shows, and a restore replaces, only the database that the profile uses now, whichever generation that is. **Changed on 2026-12-24:** a restore used to replace `vire.db` whatever was in use.
- IF the database file of another profile or of a later generation is missing, THEN the app SHALL NOT start empty, with or without copies: `profiles.json` names such a file only once it is complete. IF this happens while switching profiles, THEN the app goes back to the profile it came from. Added on 2026-12-24.
- Restoring is possible from settings and with a command (`pnpm backups`, `pnpm restore <file>`, both with `--profile=<id>` for a profile that is not in use). It first shows how many reviews are newer than the chosen copy.

- IF the disk is full, THEN the app SHALL say so, say that saved reviews are safe, and not advise restoring a copy.
- A migration runs on a copy first. IF it fails there, THEN the real database is not touched.

### REQ-030 Profiles (ubiquitous) — added on 2026-12-24
The app SHALL keep each profile in a database of its own, and SHALL find the database in use through `profiles.json`, never by assuming `vire.db`.

- The first profile starts in `vire.db`. Every later generation is `profiles/<id>/gen-NNNN.db`.
- WHEN a clean reset or a promotion has made and checked a new generation, the app SHALL switch to it by replacing `profiles.json` in one step. IF it fails before that, THEN the old database is still the one in use.
- The profile in use and the first profile cannot be deleted. Deleting any other asks for its exact name.
- WHEN a profile is deleted, its databases and all its snapshots SHALL go, the pinned ones too, and the dialog says so. Its backups stay.

### REQ-031 Snapshots (event) — added on 2026-12-24
WHEN a study day starts for a profile, and before a migration, a memory reset, a clean reset or a promotion, the app SHALL save a snapshot of its database.

- A snapshot is made with `VACUUM INTO`, passes the integrity, foreign key and search index checks, holds as many reviews as the live database, and is stored read-only with its SHA-256, which is checked before it is opened.
- Kept: every pinned one; the last 10 made by hand or before a change; of the daily ones, 7 days, 4 weeks and 6 months.
- IF a snapshot before a change fails, THEN the change does not happen. IF the daily one fails, THEN study goes on, because the day's backup (REQ-020) is made first and must succeed.
- A snapshot carries the version of the app, which is stated only in `package.json`.

### REQ-032 Recovery preview (state) — added on 2026-12-24
WHILE a snapshot is open in a preview, the app SHALL change nothing: it works on a scratch copy opened with `PRAGMA query_only`, every server function that is not on the list of reading ones answers 409, and a banner says that this is a preview.

- An export made in a preview holds what the preview shows.
- Promoting a snapshot first saves a verified `pre-promote` snapshot, then makes the next generation.

### REQ-033 Memory reset (event) — added on 2026-12-24
WHEN the user resets the memory only, the app SHALL close the open study epoch, open the next one and put every card back to new, in one transaction, and SHALL delete no review.

- How epochs behave in an export and an import is in REQ-014.

### REQ-023 Speed (ubiquitous) — added
With 10,000 cards and 100,000 log rows, on the user's machine, 95% of reveals SHALL appear within 50 ms and 95% of grades SHALL show the next card within 100 ms.

### REQ-024 Daily load (state) — added
WHILE building a day's queue, the queue builder SHALL respect a limit on new cards (10 Finnish and 5 English by default), and Today SHALL show the same number the review would start with, including cards that come back within 10 minutes, and WHEN there is a backlog it SHALL show the cards with the lowest predicted recall first and hold new cards back.

- New cards come only from chapters and packs the user has started, in the order of the manifest. Chapters the user makes and captured items count as started. Stopping a chapter holds back its new cards and keeps the rest in review. **Added in Phase 3,** because otherwise about 1,500 supplied cards would arrive in an order nobody chose.

### REQ-025 Accessibility and themes (ubiquitous) — added
Every view and layer SHALL meet WCAG 2.2 AA in both themes at 390px and 1440px, and work at 320px and at 200% zoom.

- Every page outside the main navigation has a visible way back at the top, to where the user came from, or to the page above for one who arrived by an address (added on 2026-12-24 at the user's request).
- Automated checks find only part of the problems. The keyboard, focus order, zoom and screen reader names are checked separately.

## Not in scope

Accounts, billing, social features, streaks and points, live voice tutoring, native apps, and syncing reviews between devices that are both offline.

## Coverage

| Requirement | Built in | Proved by |
|---|---|---|
| REQ-001, 002, 004 | T2.3, T2.4 | unit, property tests |
| REQ-003, 013 | T4.5, T4.6 | unit, e2e |
| REQ-005 | T4.1 | unit, e2e (b) |
| REQ-006 | T2.6, T4.2 | unit, e2e: answer absent from page and accessibility tree |
| REQ-007 | T4.3, Phase 7.3 | unit, also `rule-help` and `drawer`; e2e (c) |
| REQ-008 | T2.4, T4.4 | unit, e2e (c) |
| REQ-009, 016 | T3.6 | unit with mock model, e2e (a), hostile text fixtures |
| REQ-010 | T3.1 | unit, content check |
| REQ-011 | T3.7, T4.2, Phase 7.1 | unit, e2e (b), `accent.spec.ts` |
| REQ-012 | T3.10, T4.7 | e2e (d); an edited item survives a content update |
| REQ-014 | T4.8 | round-trip test, e2e (e) |
| REQ-015 | T3.8 | e2e (f) with the network blocked |
| REQ-017, 018 | T2.6 | e2e key sequences |
| REQ-019 | T2.2 | integration test with foreign `Host` and `Origin` |
| REQ-028 | T5.7 | unit, e2e `access.spec.ts` with a proxy in front |
| REQ-020 | T2.3, T4.8 | integration test: back up, damage, restore |
| REQ-021 | T3.6 | unit with private addresses and redirects |
| REQ-022, 026 | T3.2 to T3.5, T3.10, Phase 7.2 | content check, content sync test, unit `reading-log`, `filters` |
| REQ-029 | Phase 7.2 | unit, content check, e2e `pictures.spec.ts` |
| REQ-034 | Phase 7.2 | unit `compose`, `validate-finnish`, e2e `conversations.spec.ts` |
| REQ-035 | Phase 7.3 | unit `build`, `exercise`, `practice-words`, `compose`, `validate-finnish`; e2e `builder.spec.ts`, `try-it.spec.ts` |
| REQ-036 | Phase 8.2 to 8.4 | unit `scoped-practice`, `phase8-review`, `drawer`; e2e `phase83-declutter-practice.spec.ts`, `phase84-loops.spec.ts` |
| REQ-037 | Phase 8.2b | unit `teach-wave`, `phase8-review`, `pronunciation`; e2e `teach-wave.spec.ts` |
| REQ-038 | Phase 8.4 | unit `phase84-services`, `phase8-review` |
| REQ-030 to 033 | Phase 6.3 (as REQ-6301 to 6309), Phase 7.1 | unit `profiles`, `snapshots`, `recovery`, `reset`; e2e `v030-lifecycle.spec.ts` |
| REQ-023 | T2.4, T5.1 | benchmark, e2e `speed.spec.ts` |
| REQ-024 | T2.4 | unit |
| REQ-027 | T5.5, Phase 7.1 | unit `filters`, e2e `filters.spec.ts`, `phone.spec.ts` |
| REQ-025 | T2.6, T5.1 | axe, key sequences, screenshots |
