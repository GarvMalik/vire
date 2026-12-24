# Phase 7.3: plan, approved for parts A to D

Written on 2026-12-24 against `main` at `545d84b`. Parts A to D were approved and built the same day; part E is not started. The table below says how things stood before. Requirement ids are those of `docs/PHASE_7_BRIEF.md`.

**Goal:** you make whole Finnish sentences and not only fill gaps, and a mistake leads to a new sentence with the same rule.

**Parts A to D are built now. Part E, the visual guides, waits** until you have used the sentence builder for two weeks, as agreed in Part 1 of the brief.

## 1. What the brief asks for and what the code has

| Brief | Today | So the plan |
|---|---|---|
| Sentence builder in 5 chapters (R7.3.1) | Nothing like it. The check of whole sentences exists (`src/lib/nlp/sentence.ts`) and knows optional pronouns and punctuation, but not word order | New exercise inside the chapter page. Each sentence lists the word orders that are right |
| A prompt after every section of 5 chapters (R7.3.3) | Sections hold text, examples and tables only. The 5 chapters have 3 sections each | 15 prompts |
| Another sentence for the same rule (R7.3.4) | **The app cannot tell that two cards test the same rule.** Of 987 rule texts, 5 stand on more than one card | A "rule" becomes a section of a chapter, and the section lists its items (part A) |
| A link to the section | The page has an address for every section. The panel after a mistake has no link | Link added |
| 5-card drill after 3 misses | Mistakes are stored with their card, but not counted by rule | Counted from the reviews that are there already |
| Decision trees beyond the object (R7.3.2) | One tree, with its questions partly fixed in the code | Part E |

## 2. Decisions in this plan

1. **Nothing here touches your schedule.** The builder, the prompts, the extra sentence and the drill write no review and move no date. The only record of a mistake stays the one made today.
2. **No migration, no new card type.** The exercises are stored in the text of the chapter.
3. **The first try covers 10 chapters:** the 5 of the builder and the 5 of the prompts. They hold 30 sections, 103 items and 178 cards. A mistake on any other card works as it does today.
4. **The words in packs are left out.** Their 1,150 typed cards belong to no chapter, and guessing the rule from the form would send you to the wrong page too often.
5. **After "I'm unsure of the rule" there is one more step:** the rule, the same answer once more as today, then a new sentence. `Esc` skips it. After "A slip" nothing is added.
6. **A card that waits for its own review is not used up as practice.** The extra sentences are written for this, and a card is taken only if it is not due soon.

## 3. Size

| What | About |
|---|---|
| Sentences to build | 30, six for each of 5 chapters |
| Prompts after a section | 15 |
| Further sentences for mistakes | 44 (planned: 20; three in every section, so that a drill has something to ask) |
| **New cards in your queue** | **0** |

No Finnish speaker will have read these sentences. They get their own mark in the reading log and stand on the reading sheet, and the page says that they have not been read yet.

## 4. The parts

One agent works at a time. Each part ends with the eight checks and its own commit. Nothing is pushed unless you ask.

### A. Groundwork

- A section of a chapter file can hold `items:` (which items it explains), `try:` (a gap to fill) and `build:` (a sentence to build). All are optional, so the other 64 chapters stay as they are.
- `content:check` refuses an unknown item, an item of these 10 chapters that stands under no section or under two, a form the analyser does not know, a base word that does not lead to its form, and an exercise with its answer in sight.
- One new server function checks an answer. It runs on the server because the analyser may not go to the browser.
- The items are listed in the chapter and not marked one by one. That way an item you have edited is not offered a "new version" for nothing.

*Files:* `src/lib/shared/{content,practice}.ts` (`practice.ts` new), `scripts/{compose-content,validate-finnish,reading-log,reading-sheet}.ts`, `src/server/{library,library-handlers.server}.ts`, `src/db/library-service.server.ts`, the 10 files in `curriculum/chapters/`, `docs/content-guide.md`, `specs/{requirements,architecture}.md`, `tests/content`, `tests/server`, `tests/ui/time-limits.test.ts`

### B. The sentence builder (R7.3.1)

- It stands after the last section of *Total or partitive*, *Having: minulla on*, *Necessity*, *There is* and *Feeling causatives*, one sentence at a time, "1 of 6".
- You see the English meaning and the pieces in a mixed order. Some pieces are base words: `veli` has to become `veljeä`.
- **Keyboard:** `1` to `9` puts a piece at the end, `Backspace` takes the last one back, a base word opens a small field for its form, `Enter` checks. **Touch:** tap a piece to place it and tap it again to take it back. Nothing has to be dragged.
- The answer says which of the two is wrong, the order or a form, and why. Another order that is also right is accepted. For an order that is not on the list, the app says that it does not know it, and not that it is wrong.
- The keys work only while the builder has the focus, because the object tree on the same page uses `1` and `2`.

*Files:* `src/lib/finnish/build.ts` (new), `src/components/finnish/{Builder,ChapterScreen}.tsx` (`Builder.tsx` new), `src/components/keys`, `DESIGN.md` with a decision record in `specs/architecture.md`, `tests/finnish/build.test.ts`, `tests/e2e/builder.spec.ts`

### C. Try it, after each section (R7.3.3)

- In *The past tense*, *The basic form, the genitive and the t-plural*, *The plural stem*, *Gradation* and *Clause substitutes: manner and reported speech*, one gap to fill after each section.
- The answer comes at once, with the reason, in the way the review does it. "Show the answer" is always there.
- No points and no praise. Leaving the page clears it.

*Files:* `src/components/finnish/{TryIt,ChapterScreen}.tsx` (`TryIt.tsx` new), `tests/e2e/try-it.spec.ts`

### D. After a mistake (R7.3.4)

- After "I'm unsure of the rule": the new sentence of decision 5, and the link **Read the rule** to the right section. The way back leads to your review, at the same card.
- When 3 or more different cards of one section were missed in the last 14 days in the current study epoch, and not marked as slips, the panel offers **Practise this rule**: up to 5 sentences of that section. It is an offer, shown only at such a mistake.
- Undo, Edit card, Suspend card and "My answer was right" work as they do now.

*Files:* `src/db/{repo,study-service}.server.ts`, `src/lib/shared/{study,remediation}.ts`, `src/components/remediation/Drawer.tsx`, `src/components/review/{machine,useReview}.ts`, `src/components/finnish/PracticeRun.tsx` (new), `tests/srs/remediation.test.ts`, `tests/ui/drawer.test.ts`, `tests/e2e/remediation.spec.ts`

Then a second AI reads all new sentences, `qa-security-auditor` checks the whole, faults are fixed, and the report follows. **Here the work stops for your two weeks.**

### E. Visual guides (R7.3.2), later and with your word

| Guide | Chapter | What stands there today |
|---|---|---|
| Which vowels an ending takes, also in compounds | `fi.sounds.harmony` | 2 tables |
| The object, drawn as a map | `fi.object.decision` | The tree and 2 tables |
| In or on, as a grid of places | `fi.nouns.inner-cases`, `outer-cases` | 3 and 2 tables |
| The plural partitive, step by step | `fi.nouns.plural-stem` | 2 tables |
| Four tenses on a line | `fi.verbs.perfect` | 1 table |
| Word types and gradation in one table with filters | `fi.nouns.gradation` | 1 table |

The object guide and the plural partitive guide get a name, drawing, order and examples of their own. The ones in the Suomi books belong to Elina Nurminen, and nothing is copied. The two weeks may show that some guides are not needed.

## 5. Acceptance checklist

| Id | When it is done | Proof |
|---|---|---|
| R7.3.1 | WHEN the user builds a sentence with the keyboard alone, or by touch alone, THE SYSTEM SHALL let them finish it | Browser test of both, 390px and 1440px |
| R7.3.1 | WHEN the pieces stand in another right order, THE SYSTEM SHALL accept it | Unit test over every sentence and every listed order |
| R7.3.1 | IF only the order or only a form is wrong, THEN THE SYSTEM SHALL say which | Unit test with planted faults |
| R7.3.1 | The order in which pieces are shown SHALL not be a right answer | Test over all sentences |
| R7.3.3 | Each of the 15 sections SHALL show one prompt right after it | Test by the list of chapters |
| R7.3.3 | WHEN an exercise is answered, THE SYSTEM SHALL change no card, log, session or epoch | Test: database before and after, compared field by field |
| R7.3.4 | WHEN the user is unsure of the rule, THE SYSTEM SHALL offer another sentence of the same section, and never the same card | Server and browser test |
| R7.3.4 | The link SHALL open the section that explains the card, and the way back SHALL lead to the review | Browser test |
| R7.3.4 | The drill SHALL be offered at 3 different cards, not at 2 and not at 3 misses of one card. Slips, undone grades and earlier epochs SHALL not count | Server test of each case |
| REQ-006 | Before an answer is given, no exercise SHALL show it, also not in hidden labels | Browser test |
| REQ-012 | WHEN the course is updated, every card SHALL keep its schedule, and an edited item SHALL get no new version because of this phase | Old database against new, compared field by field |
| REQ-015 | Everything here SHALL work without a network and without keys | Browser test with the network off |
| All | The eight checks, the 19 choices, 390px and 1440px in light and dark | Real output in the report |

## 6. Risks

- **Finnish word order is free.** Some right orders will be missing from the lists. That is why the app does not call an unknown order wrong.
- **The extra step after a mistake takes time.** If it bothers you in the two weeks, it can go behind a button.
- **The panel after a mistake is the part of the app with the most states.** Part D comes last, so that A to C stand on their own if it has to change.

## 7. Not in this phase

Listening to whole sentences (7.4), English slang (7.5), the builder in more than 5 chapters, rules for the words in packs, and a score or history of the exercises.
