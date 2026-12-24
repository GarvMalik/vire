# Phase 7.2: plan for approval

Written on 2026-12-24 against `main` at `d5ec897`. Nothing in this plan has been built. Requirement ids are those of `docs/PHASE_7_BRIEF.md`.

**Goal:** the basic words and everyday conversations that Suomi 1 to 6 teach and Vire lacks, and a course that says honestly what has been read, and by whom.

**Reply `APPROVE PHASE 7.2`** to build parts A to E. Add `with F` to include the themed words as well.

## 1. What the brief asks for and what is really missing

Checked in the course as it is now.

| Brief | Today | So the plan |
|---|---|---|
| Foundations pack | Of 144 words in the nine sets, 123 have no item. Among them are nine of the numbers from 0 to 12, five weekdays, eleven months and nine colours | Adds the 123, and about 12 patterns such as the dates |
| 11 chapter groups to extend | Much is taught already: *tykätä* and *pitää*, *monta* and *paljon*, the *koti* set, *näyttää* and *kuulostaa* with *-lta*, *pisin*, *eniten*, *parhaiten*, *palella*, *huimata*, *ahdistaa*, *ei saa* and *ei tarvitse*, *kiitos avusta*, *kysyn opettajalta*, *kävellen*, *ei ole nälkä* | Adds only the gaps, about 15 items (part C) |
| Dialogues pack | An item can hold single sentences only. No screen shows an exchange | Needs a small addition to the format and one new component (part B) |
| A filter for unread items | The 197 items of Phase 6.4 (177 Finnish, 20 English) are marked as read. No record of a reader exists | Corrected in part A |
| Rename the Tampere listening group | The name is only a file name. Of its 20 words, only *moro*, *nysse* and *nääs* are local | File renamed; keys stay, so schedules stay |
| Honest level | 1,676 of 1,737 Finnish items (96%) are A1 to B1. B2 has 47, C1 has 11 and C2 has 3. The README says "from A1 to C2" | Reworded wherever the course describes itself |

**Pictures.** 154 are drawn and not used. Only 21 of them fit the words of this phase: *kuusi* the tree must not stand beside *kuusi* the number. The food, home, weather and travel pictures need part F.

## 2. Size

| Part | New items, about | New cards, about |
|---|---|---|
| B Conversations | 35 | 60 |
| C Chapters | 15 | 25 |
| D Foundations | 135 | 200 |
| **A to E** | **185** | **285**, about a month at 10 new cards a day |
| F Themes, optional | 110 | 150, two more weeks |

- The two new packs wait until you start them.
- **The words of part C go into chapters.** If you have started a chapter, its new cards join your queue, within your daily limit.

## 3. The parts

One agent works at a time. Each part ends with the eight checks and its own commit. Nothing is pushed unless you ask.

### A. An honest record of who read what (R7.2.4)

- `curriculum/reading-log.txt` records each reading: what was read, by a second AI or a person, the date, and any remark. No names. The mark `read: yes` in the files goes.
- An item written from now on is `needs-review` until the log has a **person** for it. The items that a second AI read before Phase 6.4 keep their status, and still say that no Finnish speaker has checked them.
- The 197 items become `needs-review`. Your schedules, reviews and edits stay as they are, and a copy is made first. If only the status of an item changes, the app does not offer you a new version of an item you have edited.
- "Not read yet" and "in doubt" become two different things. Otherwise "Doubtful items" would grow from 7 to almost 400 entries. That page stays short.
- Words, Decks and Finnish get a filter, **Reading**: Any, Not read yet, In doubt. On Finnish it shows the chapters that hold such items. On a phone it is behind the Filters button.
- `scripts/reading-sheet.ts` makes a page of unread items for a Finnish speaker, with room for "right" or a correction. They need no access to the app.
- The course says: strong through B1, with an introduction to B2 to C1.

*Files:* `scripts/compose-content.ts`, `scripts/validate-finnish.ts`, `scripts/reading-sheet.ts` (new), `curriculum/reading-log.txt` (new), all `curriculum/**/*.txt` (one line each), `curriculum/packs/spoken/30-tampere-listening.txt` (renamed `30-short-forms.txt`), `src/lib/shared/{content,library}.ts`, `src/db/library-service.server.ts`, `src/components/words/{FilterBar,filters,format,WordsScreen,NoteScreen}`, `src/components/finnish/FinnishScreen.tsx`, `README.md`, `CLAUDE.md`, `docs/content-guide.md`, `specs/{requirements,architecture}.md`, `DESIGN.md`.

### B. Everyday conversations (R7.2.3)

- An item may hold an exchange of 3 or 4 turns, each with its standard form, spoken form and meaning. One turn is left open: it is yours.
- The card shows the turns before the open one. You write your own line, then compare it with 2 to 4 good answers and grade yourself. This is how the English rewriting cards work, so **no new card type and no migration** is needed.
- Each turn can be played, always from its spoken spelling. `R` switches between spoken and standard.
- Pack `fi.pack.everyday-dialogues`, eight to ten exchanges and about 25 phrases:
  1. First meeting
  2. Café and shop: is this seat free, no receipt
  3. Asking the way, also inside a building
  4. Suggesting a time
  5. Saying no and offering another time: *käykö sulle, en pääse, palataan*
  6. Giving an opinion and agreeing: *musta, niin minäkin, en minäkään*
  7. Describing a word you have forgotten: *semmonen, sen avulla voi*
  8. Asking for language help: repeat, spell, what does it mean

*Files:* `src/lib/shared/{content,card}.ts`, `src/db/json.server.ts` (search), `scripts/{compose-content,validate-finnish}.ts`, `src/components/ui/Dialogue.tsx` (new), `src/components/review/{Prompt,Answer,ReviewScreen,say}`, `src/components/words/{NoteScreen,format}`, `curriculum/packs/everyday-dialogues/` (new), `src/content/manifest.json`, `docs/content-guide.md`, `specs/`, `DESIGN.md`.

### C. Gaps in existing chapters (R7.2.2)

| Chapter or pack | Added |
|---|---|
| `fi.sentences.possession` | **A correction.** The chapter says that *ei ole kiire* and *ei ole kiirettä* are both right, but a card from Phase 6.4 marks *kiirettä* as wrong. It will accept both. The set *nälkä, jano, kylmä, kiire* is taught already |
| `fi.sentences.necessity` | Spoken *ei tarvi, ei tartte* |
| `fi.sentences.tunneverbit` | Items for *naurattaa, nukuttaa, itkettää, janottaa, kaduttaa* |
| `fi.nouns.comparison` | *Yhtä … kuin* as a rule; *lämpimin* |
| `fi.rections.from` | *Saada* with *-lta*: getting something from someone |
| `fi.verbs.past` | *Me ei menty, me ei puhuttu, ne ei menny* as cards. Today only *me ei tiedetty* has one |
| `fi.verbs.conditional` | *Olis, tulis, pitäis, olispa, lähdettäiskö*; three steps of politeness |
| `fi.sentences.weather` | *Varttia yli, tasan* (from the Suomi list, not in the brief) |
| `fi.pack.health`, `fi.pack.work` | One card that chooses between *kipeä*, *särkee* and *sattuu*, which are explained already; *gradu, dippatyö, toissa vuonna, vuoden päästä* |

The brief writes *ne ei mennyt*. In speech that is *ne ei menny*, so the course teaches that form.

New cards go after the old ones in their item, so no schedule moves.

*Files:* the chapter and pack files above in `curriculum/`.

### D. Foundations (R7.2.1)

Pack `fi.pack.foundations`, written and committed in two batches so that you can look at the first before the second is written.

1. **Closed sets, about 65 items:** numbers from 0 to 1,000, ordinals to 100, dates in three ways, weekdays, months, colours. The teens and tens are taught as a pattern, not as a hundred items.
2. **People and daily life, about 70 items:** family, clothes and dressing, hobbies, character and looks as pairs of opposites.

- A word that already has an item is not added again. Its neighbours name it, so that *maanantai* is not missing from the week.
- **About 20 cards ask with a picture** in place of the meaning, so the number of cards does not grow. Each picture has an English description for screen readers. You get a sheet with the candidates first. Any that you cannot recognise without its word is dropped.

*Files:* `curriculum/packs/foundations/` (new), `src/content/manifest.json`, `src/lib/shared/card.ts` (a picture in the question), `src/components/review/Prompt.tsx`, `src/components/ui/Picture.tsx`, `scripts/{compose-content,validate-finnish}.ts`, `specs/requirements.md` (REQ-029), `DESIGN.md`.

### E. Second reading, audit and report

- A second AI reader goes through everything new and the 177 unread Finnish items. It corrects mistakes and logs what it read. Those items stay `needs-review`, because only a person changes that.
- The independent read-only audit, fixes, all checks again, and the phase report. Then I stop.

### F. Optional: themed words

About 110 words for food, home, weather, nature and travel, added to the packs that exist. This is where most of the 129 remaining pictures get their word. **I would do this, but after A to E and as its own step**, because it adds two weeks of cards.

## 4. Acceptance checklist

| Id | When it is done | Proof |
|---|---|---|
| R7.2.1 | WHEN the user opens Foundations, THE SYSTEM SHALL list every word of the nine sets that had no item before | Test with the full word list: each has exactly one item of its own in the course |
| R7.2.1 | No new Finnish word repeats an item that exists with the same meaning. A few old pairs exist, such as *kysyä*, and stay | New check in `content:check` with a list of the old pairs, and a planted duplicate that makes it fail |
| R7.2.2 | WHEN the course is updated, every old card SHALL keep its schedule and history | Test: database before and after, compared field by field |
| R7.2.2 | Each addition in part C has a rule and a card that asks for the form. *Kiirettä* is accepted | Test on the listed keys |
| R7.2.3 | WHEN a conversation card comes up, THE SYSTEM SHALL show the turns before the open one, and nothing of the answer | Browser test, keyboard only, 390px and 1440px |
| R7.2.3 | WHEN a turn is played, THE SYSTEM SHALL use its spoken spelling | Unit and browser test |
| R7.2.4 | IF the log has no person for a new item, THEN it SHALL be `needs-review` | Test: `read: yes` or an AI entry does not change that |
| R7.2.4 | WHEN the user chooses "Not read yet", the list SHALL show the 197 and all new items. "In doubt" SHALL show the 7 | Server and browser test |
| R7.2.4 | WHEN only the status of an item changes, THE SYSTEM SHALL not offer a new version of it | Server test with an edited item |
| R7.2.4 | "Doubtful items" does not fill up with unread items | Browser test |
| REQ-029 | IF a picture is the question, THEN its description SHALL not hold the Finnish word | `content:check`, with a planted fault |
| All | The eight checks, the 19 choices, 390px and 1440px in light and dark | Real output in the report |

## 5. Rules for this phase

- **Suomi 1 to 6:** only which topics are taught. Every sentence, explanation and exchange is Vire's own. The two diagrams by Elina Nurminen are not rebuilt.
- **Spoken Finnish** is general spoken Finnish. Tampere forms are for recognition.
- **Existing keys never change**, and no migration is planned. If one turns out to be needed, I stop and ask.
- Tests that hold fixed counts (16 packs, 9 packs on Words) are updated by hand, not loosened.

## 6. Risks

| Risk | Answer |
|---|---|
| The analyser proves that a form exists, not that a sentence is natural | Second AI reading, `needs-review`, and the reading sheet for a Finnish speaker |
| Forms such as *kiire* and *kiirettä*, or *ei tarvi* and *ei tartte*, vary between speakers | Both forms accepted where both are said, and a remark for the reader |
| More new cards than you want | New packs start only when you start them. Part F is separate |
| Your own answer in a conversation can be right and not on the list | You compare and grade it yourself. The app never calls it wrong |

## 7. Not in this phase

The sentence builder and visual guides (7.3), listening to whole sentences (7.4), English slang (7.5), study, online and country words from the Suomi list, and the crowded chart labels and table on Memory with doubled text, which the 7.1 audit found.
