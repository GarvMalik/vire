# Writing content for Vire

What the first seven chapters taught, for everything that follows. The course is written in `curriculum/`, in the format at the end of this page. `pnpm content:compose` turns it into `src/content`, which is what the app loads and is never edited by hand. `pnpm content:check` proves that a form exists. It cannot see a false rule, an unnatural sentence or a missing answer.

## Rules and explanations

1. Hold every rule against the chapter's own table and examples. "Only", "every", "never" and "one rule" are claims to be proved.
2. Name the exception the learner meets that same week, even in half a sentence: *auto : auton*, *ostan*, *yhden lipun*.
3. Glosses obey the object chapter. An English "-ing" beside a total object teaches the opposite of the rule.

## Cards

4. For each typed card, list what else a Finn could put in the gap: possessive forms, the other local case, the zero person, the fuller or shorter spoken form. Accept it, or change the cue so that it no longer fits.
5. A rejection says what the form really is. If it is good Finnish, it says so.
6. The prompt does not show the case it asks about.
7. A note explains its own card. It is not reused on a sibling that asks something else.
8. A typed answer in speech has `register: "spoken"`, which also lets the usual variants through.

## Spoken lines

9. The default line is general spoken Finnish, not the speech of Helsinki. Keep the full endings of the local cases: *talossa*, *täällä*, *mulla*, *siitä*, *mistä*, *vielä*. Use *mä*, *sä*, *mun*, *oon*, *meen*, *tuun*, *se*, *ne*, *me* with the passive, *-ks*, *tää*, *toi*, *punanen*, *vaikee*, *kahvii*, *meiän*, *tiiä*, *mut*. The short forms *talos*, *tääl*, *mul* belong to the chapter about them, and are accepted when typed.
10. Write the line from scratch. Do not make it by deleting letters: speech often uses another word (*tykätä*, *polttaa*, *missä* for *jossa*).
11. The standard line is truly standard, with its possessive suffixes.
12. *Mää*, *sää* are accepted where *mä*, *sä* are asked for. Other regional forms are for recognition.

## Status

`curriculum/reading-log.txt` holds who has read what, one line for each reading. The status follows from it (R7.2.4):

| In the log | Status | The app says |
|---|---|---|
| `person`: someone who speaks the language | `reviewed` | Read by a person who speaks Finnish |
| `early-ai`: a second AI, before Phase 7.2. Closed, no new lines | `reviewed` | Checked by a second AI reader. No Finnish speaker has checked it |
| `ai`: a second AI since then | `needs-review` | not read yet |
| nothing | `needs-review` | not read yet |

An item with a `doubt:` is `needs-review` whoever has read it, and the app lists it under "Doubtful items". Write a doubt only for a real question, not because nobody has read the item.

When an item is changed after a reading, the reading no longer holds: take its slug out of the line. An `early-ai` line names each item, so that one added later is not taken for read; `(text)` is the chapter's own text. `scripts/reading-sheet.ts` makes a page for a person to fill in, and its answers are lines for the log. Only the orchestrator writes the log, and a `person` line only from what a person sent.

## The format

One thing to a line. Fields are separated by ` | ` with a space on both sides, and `-` is an empty field. `*form*` marks a cited word form. Lines that start with `//` are skipped. `curriculum/chapters/verbs/type-1.txt` and `curriculum/packs/core/00-sample.txt` are good examples.

**A chapter** is one file, `curriculum/chapters/<domain>/<name>.txt`. Title, level and domain come from `src/content/manifest.json`.

```
key: fi.verbs.type-1
idea: One paragraph: what to understand before memorising.
confused: fi.nouns.gradation | How to tell them apart, or what they share.

== Heading of a section
Running text, on one line or several.
table: Caption
| Person | puhua | Meaning (en)
| minä | puhu|n | I speak
ex: Standard sentence. | Spoken sentence. | English. | Regional, only where documented.
```

A table column holds Finnish unless its title ends in ` (en)`. In a Finnish cell a bar with no spaces, `puhu|n`, marks an ending. At most 6 columns, 24 rows, 8 sections, 8 examples in a section, 4 `confused`. Text is at most 1200 characters, one line of any other kind 600, and a `rule` 900.

A section can say which items it explains and hold exercises (REQ-035). They come last in the section, in this order:

```
items: negation partitive-verb
try: slug | Seison ___. | sillalla | silta | I’m standing on the bridge.
no: siltalla = The ending closes the syllable, so *lt* weakens to *ll*.
rule: Why this is the form.
more: slug | written like `try:`
build: slug | I found the key under the sofa. | löysin + avain > avaimen + sohvan alta | .
also: sohvan alta + löysin + avaimen
not: puhelin + on + laukussa = What this order says instead.
no: avain > avainta = Why this form is wrong.
lemma: lasten = lapsi
is: autoa = osanto
rule: Why the sentence is like this.
```

- Once a chapter has an `items:` line, every item stands in exactly one section, or in `unexplained:` at the top of the file. A mistake on the item then leads to that section, so name only a section that states its rule.
- `try:` stands after its section, `more:` is kept for a mistake, and `build:` stands at the end of the chapter. The slug is one of a kind in the chapter and never changes: the reading log uses it.
- In `build:`, a piece with `>` shows its base word, and the learner types the form. Write every natural order as an `also:` line. An order that is not listed is called unknown, not wrong, and one that means something else gets a `not:` line.
- The sentences are new: none may stand in the chapter already. The answer to a `try:` may not stand in the section above it.

**A pack** is a folder, `curriculum/packs/<name>/`, of files that each start with `key: fi.pack.<name>`, `prefix: fi.<name>` and, in the first file, `intro:`. Items are ordered by level when they are put together.

**A note**, in both:

```
# slug | lemma | word, phrase, sentence or concept | part of speech, or - | A1.1 | gloss
nuance: How it is used, and what the gloss does not say.
spoken: tehä
forms: I, present = teen; I, past = tein
ex: Mitä sinä teet? | Mitä sä teet? | What are you doing?
doubt: Only if something is uncertain, and what.
picture: porkkana
```

`picture:` is the name of a file in `src/pictures`, without `.svg`. Use it only where the picture shows this meaning of the word: *kurkku* as a throat gets no cucumber. It appears after the answer and on the word's page.

`spoken` is needed only when speech differs from the lemma. English notes also have `strength:`, `register:`, `collocations: a; b; c` and one or more `near: word = difference`.

English slang, idioms and phrasal verbs have these lines too. They feed the filters on Decks, the search and the choice of voice. Leave out what is not known.

| Line | Holds |
|---|---|
| `region:` | `british`, `american`, `australian`, or `global` if it is at home everywhere. Where it is used now, not where it was born |
| `rudeness:` | `none` (safe at work), `mild`, `rude`, or `offensive` (to recognise only) |
| `currency:` and `checked:` | `established`, `current` (popular, may pass) or `dated`, and the month of that judgement: `2026-12`. Always both |
| `tier:` | `1` heard every day, `2` common, `3` rare |
| `neutral:` | What to say where the item does not fit |
| `tone:`, `boundary:` | The feeling it carries, and where it stops fitting |
| `literal:`, `origin:` | What the words say one by one, and where the expression comes from. Only from a source that can be named |

`content:check` compares English headwords across all packs without articles, a leading *to*, capitals, accents and punctuation, so *a cop-out* and *cop out* cannot both be items. It also asks for region and rudeness wherever the register says *slang*.

**A card** follows its note:

```
> flip
> flip | text shown | answer
> typed | Mitä sinä ___? | teet / another right answer | tehdä | gloss, if the example's does not serve
no: teette = This is the form for *te*.
rule: What makes this the right form.
vs: teen | I do | tekee | he or she does
```

- `> flip` alone asks for the meaning of the lemma.
- A typed card's sentence with the answer filled in must be an `ex` of the note or of the card. Its gloss and spoken version then come from there.
- **A card that asks with a picture:** `> typed | Kuvassa on ___. | huivi |` and under it `picture: huivi`. The cue is the first letter unless you write one, and the instruction is “Name what the picture shows”. The English description comes from `src/pictures/pictures.json`, and must not hold the Finnish word. Use one only where someone who does not know the word can say what is drawn. It takes the place of the card that asks for the meaning.
- The analyser works out the grammar of the first answer from the cue's first word, or from `lemma: x`. If the form can be read in several ways, it lists them: choose with `is: omanto` or `is: plural`. `features: none` is for spoken forms and other answers the analyser cannot read; a standard one-word answer needs its grammar, so list an unknown word in `exceptions` or choose another.
- `ex: Hän lienee kotona. | ~ Se on varmaan kotona. | …`: a `~` before a spoken line says that it is worded differently, as when speech has no such form. Then only the words are checked, not the pairing, so use it only where word by word is impossible.
- `reg: spoken` for an answer in speech. `form:` overrides the short grammar line, which is otherwise written for you. `instruction:` overrides the usual wording. `vs` can end in ` | remark` when the lines comment on the forms and do not translate them.
- `> decide | question sentence | answer` and `> listen | Which word is it? | answer` need `options: a; b; c`. A `listen` card also needs `lang: en`. When the spoken clip differs from the written answer (for example, spoken Finnish matched to standard Finnish or English), add `audio: Spoken sentence.` (and `to: en` when the options are English). `audio:` is played aloud and never shown before reveal. Nothing but the sound or the sense may give the answer away: let the forms take turns as the right one, not always the dictionary form, keep the answer from being the longest option more often than chance, and never offer two options that sound the same (*tule tänne* and *tulet tänne*).

- `> register | sentence shown | answer / another answer`, then `to: spoken` or `to: standard`. The two sentences are the two sides of one `ex` of the note, not a `~` line, and they differ. The gloss and instruction come by themselves. `no:`, `rule:`, `vs:` and `form:` are optional. Another spoken answer must follow from the sentence shown by the spoken rules.
- `> upgrade | weak sentence | model / model` (English, 2 to 4 models), with `instruction:` naming the aim and `rule:` saying what the better version does. The weak sentence is correct grammar; its fault is precision, strength of claim, register or collocation. Every model uses the item. The user compares and grades.
- A conversation (REQ-034) is a note of the kind `concept` with 3 or 4 lines `they: standard | spoken | English` and `you: …`, in their order. `> talk | 2 | What the learner wants to say, in English` leaves the second turn open. It must be a `you:` line, which is the first good answer. Add 1 to 3 others with `say: standard | spoken | English`, and a `rule:`. The learner compares and grades. Write *sä* to one person of any age, unless the scene is formal. The English task says what to say, never which words to use.
- Register and upgrade cards go last in their note, so that the places of earlier cards, and their schedules, do not move.

A Finnish word is taught once. `content:check` refuses a second item with the same word anywhere in the course. `src/content/repeated-words.json` says how many items a word may have: the pairs from before Phase 7.2, and words that are only written alike. Add to that list only when a chapter needs a word of its own to show its grammar, and prefer a note of the kind `concept` for that.

A new item in an old file counts as read if the file's line in the reading log says `all`. Add its slug to `except` there.

Words the analyser does not know go in `src/content/exceptions.<name>.json`, spoken forms that no rule explains in `src/content/spoken-forms.<name>.json`, one file for each writer, each entry with its reason. An entry holds in every file, so it is for the same word in another form or its everyday synonym (*leffa* for *elokuva*), never for a sentence built differently.
