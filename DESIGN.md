# Vire design system

Status: locked at Gate 1 on 2026-12-23. A change here needs a decision record in `specs/architecture.md`.

This file is the authority for how Vire looks, moves and speaks. `src/styles/tokens.css` implements section 2 exactly. The lint and audit rules named in section 9 enforce it.

## 1. Thesis

**Nordic-editorial paper and ink.** Vire should read like a well-set Finnish grammar that happens to respond to the keyboard. Order comes from type, alignment, space and hairlines. Boxes, shadows, gradients and decorative icons are not part of the vocabulary. A teaching picture is not decoration: it shows what a word means (section 5).

Three tests for any screen:

1. Cover the accents. Is the hierarchy still clear in ink alone?
2. Is the Finnish (or English) being studied the largest and darkest thing on the page?
3. Could any element be removed without losing meaning? Then remove it.

## 2. Tokens

### 2.1 Colour

Every contrast figure below was computed from the OKLCH values. The hex equivalents match those in the brief exactly. "Worst" is the lowest ratio across canvas, surface and elevated.

| Token | Light | Worst | Dark | Worst | Role |
|---|---|---|---|---|---|
| `canvas` | `oklch(0.970 0.0070 88.6)` | | `oklch(0.198 0.0076 248.2)` | | Page |
| `surface` | `oklch(0.943 0.0111 89.7)` | | `oklch(0.237 0.0113 254.1)` | | Rail, inset passages |
| `elevated` | `oklch(0.991 0.0041 91.4)` | | `oklch(0.270 0.0133 253.0)` | | Drawer, palette, fields |
| `border` | `oklch(0.881 0.0175 84.6)` | 1.21 | `oklch(0.323 0.0165 255.6)` | 1.20 | Hairlines (decorative only) |
| `border-strong` | `oklch(0.800 0.0196 83.1)` | 1.58 | `oklch(0.413 0.0218 253.5)` | 1.73 | Section rules, table heads (decorative only) |
| `control` **new** | `oklch(0.600 0.0200 83)` | 3.34 | `oklch(0.560 0.0200 250)` | 3.24 | Edges of inputs, toggles, checkboxes |
| `ink` | `oklch(0.233 0.0098 248.2)` | 14.18 | `oklch(0.934 0.0112 89.7)` | 12.40 | Text |
| `ink-muted` | `oklch(0.435 0.0181 251.4)` | 6.71 | `oklch(0.762 0.0164 248.0)` | 7.08 | Secondary text |
| `ink-subtle` | `oklch(0.496 0.0175 251.3)` | 5.16 | `oklch(0.668 0.0188 248.1)` | 5.00 | Metadata, key hints |
| `fjord` | `oklch(0.403 0.0680 235.3)` | 7.60 | `oklch(0.715 0.0737 230.8)` | 6.06 | Primary action, kirjakieli |
| `pine` | `oklch(0.405 0.0564 174.6)` | 7.41 | `oklch(0.714 0.0790 169.9)` | 6.16 | Stable memory, Easy |
| `ochre` | `oklch(0.509 0.0995 69.3)` | 5.00 | `oklch(0.757 0.1174 73.3)` | 6.82 | Puhekieli, Hard, caution |
| `terracotta` | `oklch(0.488 0.1353 31.5)` | 5.71 | `oklch(0.689 0.1303 31.2)` | 5.12 | Again, lapse, remediation, error alerts |
| `slate-en` | `oklch(0.396 0.0615 264.5)` | 7.97 | `oklch(0.730 0.0625 264.1)` | 6.28 | Decks (English) |
| `on-accent` **new** | same value as `elevated` | 5.75 | same value as `canvas` | 6.18 | Text on a filled accent |

Two tokens are added to the brief's wall:

- `control`: the brief's borders reach at most 2.09:1. WCAG 1.4.11 needs 3:1 for the edge that identifies a form field, and axe does not test for it.
- `on-accent`: names the brief's rule for filled buttons, so no component has to branch on theme.

Rules:

- Colour never carries meaning alone. Each register, grade and track also has a word or a mark.
- Tints: an accent at 10 to 14% over the page colour, and only behind `ink` text. Never put accent-coloured text on its own tint.
- One filled accent button per view at most.
- `transparent` and `currentColor` are allowed. No other colour outside this table is, except inside a teaching picture, which uses only the `--pic-*` tokens. Those are never used for anything else, and never for text.

### 2.2 The wall

`@theme` starts by clearing the default scales so generic utilities do not exist: `--color-*`, `--font-*`, `--text-*`, `--radius-*`, `--shadow-*`, `--ease-*`, `--animate-*`, `--blur-*`, each set to `initial`. Dark values are set on `[data-theme="dark"]`. The theme is applied by a small script in the document head, before first paint, from the saved choice or else the system setting.

Spacing base `0.25rem`. Use steps 1, 2, 3, 4, 5, 6, 8, 12, 16, 24. Layout sizes are named tokens, so nothing needs an arbitrary value: `rail` 240px, `rail-slim` 56px, `sheet` 720px, `palette` 640px, `drawer` 440px, `margin-note` 220px, `measure` 68ch, `reading` the measure and the margin column with the gap between them, `palette-top` 12vh, `drawer-tall` 88vh, `target` 44px. Radii: `sm` 4px (fields, buttons), `md` 8px (palette, popover), `lg` 12px (drawer's leading corners only). No shadows, except one for layers above the page: `--shadow-layer: 0 12px 32px -12px oklch(0.233 0.0098 248.2 / 0.25)`.

### 2.3 Type

Self-hosted from `@fontsource-variable/newsreader/opsz.css` (and `opsz-italic.css`), and `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono` weights 400, 500, 600. The files include Latin and Latin-Ext. Preload Newsreader roman and Plex Sans 400.

| Token | Family | Size / line (390px) | Size / line (1440px) | Used for |
|---|---|---|---|---|
| `headword` | Newsreader 500 | 28 / 34 | 36 / 42 | Word or phrase on a card |
| `title` | Newsreader 500 | 26 / 32 | 32 / 38 | Page and chapter titles |
| `heading` | Newsreader 500 | 20 / 28 | 22 / 30 | Sections |
| `reading` | Newsreader 400 | 20 / 30 | 22 / 33 | Sentences, examples, prompts |
| `body` | Plex Sans 400 | 16 / 25 | 16 / 25 | Explanations; at most 68ch wide |
| `ui` | Plex Sans 500 | 15 / 22 | 15 / 22 | Buttons, navigation, labels |
| `data` | Plex Mono 400 | 13 / 20 | 13 / 20 | Intervals, glosses, gradation, counts |
| `hint` | Plex Mono 400 | 12 / 16 | 12 / 16 | Key hints only |

- `font-optical-sizing: auto`; mono uses `tabular-nums`.
- Text fields are never below 16px, so iOS does not zoom.
- Sentence case everywhere. No all-caps, no letterspaced eyebrow labels.
- Finnish has long words. Finnish text sets `lang="fi"` with `hyphens: auto` and `overflow-wrap: break-word`. Headwords do not hyphenate; they step down one size when longer than 18 characters at 390px.
- Italic Newsreader marks a cited word form in running text, as in a grammar book. Content marks it with asterisks: `The adessive *-lla* closes the syllable`. English glosses are set in roman, in single quotes.

## 3. Layout

**Desktop, from 1024px.** A 240px rail on `surface` with a hairline on its right edge. It collapses to 56px with `[`. Reading pages use an asymmetrical grid: 24px gutter, text column of at most 68ch, then a 220px margin column for notes, cards and glosses, like the outer margin of a printed grammar. The margin column folds under the paragraph it belongs to below 1200px.

**Mobile, 390px.** 20px side margins. A bottom bar with five items, each an icon over its label: Today, Finnish, Words, Decks, Memory. When enlarged text leaves less than 19 of its own `rem` for them, the icons go and the labels stand in two rows, whole, in a bar of the same height, and the current one is underlined instead of having a line above it. Capture is a labelled button in the top bar. During review the bottom bar gives way to the grade row.

**Study sheet.** At most 720px wide, with at least 48px of clear space on each side on desktop. While reviewing, the rail collapses to 56px and nothing else is on screen except a progress line in `data` type ("12 left, 5 of them coming back"). The first number is the one Today shows. The second is what has been answered and returns through its learning steps, so that every new answer moves one of the two. A total would grow as new cards come back through their learning steps.

In a ruled list with actions, rows stack below 640px (title and metadata, then buttons 12px below) and align actions to the right edge from 640px upward (matching section 5, which has the exception for packs), ensuring clean 320px/390px and 200%-zoom legibility.

**The way back.** A page that is not in the main navigation starts with "Back", an arrow and the word, above its title: an item, a chapter, Doubtful items, Cards that keep slipping, Settings, Capture, and a page that is not found. It leads to the page the reader came from, or to the page above for someone who arrived by an address. An open pack has "Back to packs" in the same place, which leads to its row. The review keeps its cross, because leaving it ends something. Nothing else on a page may do the same job under another name.

Targets are at least 44×44px on touch and 32px high on desktop, with 24px as the absolute floor (WCAG 2.5.8). Nothing scrolls sideways at 320px, and all pages still work at 200% zoom.

## 4. Views

### 4.1 Today

```
 Today                                        Wed 23 December

 34 to review, about 12 minutes
 ─────────────────────────────────────────────────────────
 Finnish, standard and spoken                          22
 Decks                                                  8
 ─────────────────────────────────────────────────────────
 [ Start  Space ]        Practise a chapter     Add something

 Contrast
 Partitive or total object, 17 cards                 [ Start ]

 Acquiring now
 Object cases                               3 of 9 settled
```

One sentence, one ruled list, one filled button, which comes before anything optional so that it is in view on a phone. Contrast drills have a section of their own, because their cards can be due as well and must not be counted twice. There are no stat tiles. When nothing is due it says when the next card is and offers a chapter.

### 4.2 Review

Order of the sheet, top to bottom: context line (`data`: chapter, mode, register), prompt (`headword` or `reading`), answer area, grade row.

- Before reveal, the answer area holds one hairline and the hint `Space`. The answer is not in the DOM, and no layout hint gives away its length.
- After reveal, the answer appears instantly under the hairline, with its picture on the right if it has one, then the note, then the example pair.
- Grade row: four equal text buttons split by hairlines. Each shows its key, its word and the next interval: `1 Again 10m`, `2 Hard 2d`, `3 Good 5d`, `4 Easy 12d`. Only the word carries the accent. No fill. In a non-scheduled Cram / Practice drill (D28), the context line carries `"Practice drill · Schedule unchanged"` and the four grade buttons omit interval dates so the learner is never misled into thinking FSRS dates changed.
- The buttons keep their position across all modes and are the same width at 390px.
- Every key has a visible control for touch: "Show answer", "Undo", "Edit", "Bury until tomorrow" (in scheduled sessions), and a close button.

Conversation (REQ-034): each turn is a line of `reading` with its English under it in `ink-muted` and its two sound buttons at the right, under `They` or `You` in `data` size. The learner's own turns have a 2px `border-strong` rule at the left. No bubbles, no faces, no colour for a speaker. The turns so far stand above the field, the good answers take the place of the model answers, and what comes next follows under “And then”.

Register block: kirjakieli and puhekieli sit side by side on desktop and stacked on mobile, with their names always written out. The active one is in `ink`, the other in `ink-muted`, with a 2px rule in `fjord` or `ochre`. Regional notes come after both in a separate block headed "Heard around Tampere", with the line "For listening. Not needed in YKI answers."

Sound: the two sound buttons stand beside the text they say, or under it where the line is full: the question, the answer, "You heard", and each register of each example. Before the answer only the question can have them. The switch between the registers stands with the first sentence that has two, and in a conversation under the turns so far.

### 4.3 Remediation drawer

From the right at 440px on desktop, from the bottom at up to 88% height on mobile. The card stays visible beside it on desktop. Contents, in order:

1. What you wrote and what was expected, aligned one above the other. Changed characters are underlined and labelled, for example `kk→k`; colour only supports this.
2. "What happened?" with two choices: "A slip, I know this" and "I'm unsure of the rule".
3. The rule, in two or three sentences, and one contrasting pair.
4. After "I'm unsure of the rule", where the chapter says which section explains the card: a quiet link, "Read the rule: " and the heading of the section. The way back opens the drawer again as it was, with what was typed for the card and with the card as it is now. A new sentence (6) starts afresh.
5. A field with the original prompt. A correct entry closes the drawer and moves on, or brings the next line.
6. After a gap in the rule, where there is one: "A new sentence from the same section", an exercise as on a chapter page (4.4), in the place of the field. When three or more cards of that section were missed in two weeks, one line says so, with the button "Practise this rule" for up to five sentences. It is an offer. "Next card" and `Esc` always lead on.
7. "Skip this step", in plain text.

Neutral wording throughout. Never "Wrong", "Oops" or "Incorrect!".

### 4.4 Grammar

The index is a table of contents: domain, then chapters with their CEFR level and a count of settled cards, in one column with leader space and no boxes. A chapter page runs: title, the idea in one paragraph, worked examples, reference table, what it is confused with, cards. Tables use horizontal rules only, and morphemes are marked by weight (stem 400, ending 600).

Above the contents, and above the list on Words and Decks, stand labelled drop-downs: Level, Progress, Order, Reading. On Decks, the four primary drop-downs (`Level`, `Progress`, `Order`, `Region`) sit in one row on desktop while secondary filters (`Rudeness`, `How common`, `Reading`) tuck behind a `"More filters"` toggle (showing the active count when set) so desktop rows stay calm (D28). From 640px drop-downs stand two to a row, and from 1024px four. On a phone one button, "Filters", opens them one below the other. Closed, it says how many are set, "Filters, 2 on", so that the first chapter or word is in view without scrolling. A choice is short enough to be read whole in its drop-down at 390px when the text is doubled. One `data` line says how much fits, beside the button on a phone and below the drop-downs otherwise, with "Show all" once anything is chosen. By "Recently seen" the domains give way to one list, and each row says when it was last seen.

On Finnish, domain sections may collapse into hairline accordions showing chapter and settled counts (with `"Expand all"` and the active or suggested domain open by default). On Words, Decks and Settings, WAI-ARIA underline sub-tabs (`role="tablist"`, 2px `fjord` indicator on the active tab, no boxes or pills) split long dual-purpose pages into calm views: `Packs` and `All words` / `All items` (with collapsible Decks category groups), and `Study`, `Memory`, `Data & recovery` and `Devices` on Settings with at most one Save bar per tab (D28). Every preserved phone pack-row layout, contrast-drill alignment, Back button and filter behavior remains intact.

One line at the top of Finnish, and one below the buttons on Today, names the next chapter: the easiest that has not been opened. It is a link and locks nothing. On Decks the supplied packs stand under headings of their kind in `ui` type, the user's own decks last. On an item's page the actions (Mark as doubtful, Edit item, Delete item) come after everything the item says, and before its cards.

The object decision tree is a list of four yes/no questions that open in turn. Answers are `1` for yes and `2` for no, or arrow keys and `Enter`. It can be read without colour, and it is not drawn as a node diagram.

After a section, a chapter can ask one question under the heading "Try it": a sentence with a gap, its meaning, and a field for the form of the word that is named. The answer comes at once, in the words of the review, and "Show answer" is always there. Leaving the page clears it.

A sentence builder stands after the last section of a chapter that has one, one sentence at a time, "1 of 6" (D25). From the top: the meaning, the line of the sentence, the pieces in mixed order, one line that says what to do, "Check" and "Show answer". A piece is a button. Placed, it stands in the sentence without a box, in `reading`, and pressing it again takes it back. A base word shows `…` after it, and gets a field for its form once it is placed. Nothing is dragged, and nothing moves by itself. What is said about an answer stands under the buttons: each form that does not fit with its reason, and then the order. An order that is not on the list is called unknown. The answer shows what was written above what was expected, and other right orders below. No count of right answers, and no praise.

### 4.5 Capture

A panel 640px wide, 12vh from the top; full height at 390px. One labelled field takes a word, sentence, concept or link. Below it, one line states what was recognised ("Finnish word", "Grammar concept"), which can be changed. A duplicate is shown before anything is sent for enrichment. Results are an editable list of cards, each with a checkbox, and one button: "Add 3 cards". With no AI key, the same panel opens the manual form and says so in one sentence.

### 4.6 Memory

Four figures in one column, each with a one-sentence reading above it written from the data ("You remember a little more than predicted"):

1. Predicted against actual recall: points with a diagonal reference, sized by number of reviews, with bins of fewer than 10 reviews hollow.
2. Cards by days to 90% recall (`S90`), per track: bars from zero, `fjord` for Finnish and `slate-en` for Decks.
3. Next 30 days: daily bars from zero, today marked by a label.
4. Weakest areas: a ruled table of chapters with lapses and a "Practise contrast" link.

Below the figures stand two lists: the cards that keep slipping, with the way to the wizard, and the suspended cards, each with "Bring back" at the right edge.

Chart rules: direct labels instead of legends, at most three gridlines in `border`, axes start at zero for lengths, and every chart has a table view and a text summary for screen readers. With too little data, the chart is replaced by a sentence saying how many reviews are still needed.

### 4.7 Sign-in and other devices

The sign-in page exists only while access from other devices is on (REQ-028). It is one plain page without the rail: the name in the title size, one line saying what it opens, the password field with the focus in it, any error under the field, and one primary button. The column is as wide as a drawer and starts high on the page, not in a card and not in the middle. It says nothing about the course or about the person. It works without scripts.

When a session ends while a page is open, a dialog "Sign in again" asks for the password over that page. After signing in, what was refused is sent again by itself, so nothing typed or graded is lost. Closing the dialog leaves the page as it was, with the reason beside what was not saved.

Settings has a section "Other devices": whether access is on, the address, how many devices are signed in, and two plain buttons to sign out here or everywhere. While access is off, it says so in one sentence and points to the README.

The app icon is a cream serif V on fjord blue, the primary colour of the light theme. It is the only place where the name becomes a mark.

## 5. Components

- **Buttons.** Primary: `fjord` fill, `on-accent` text. Secondary: `control` edge, `ink` text. Quiet: text with an underline on hover. Press scale 0.98.
- **Rows with buttons.** Below 640px every row stacks: title and data, then its buttons 12px under them. From 640px every row has its buttons on the right. The length of a title never decides it, so rows in one list always look alike. **One exception, chosen by the user:** a pack's row keeps its two buttons at the right on a phone too, "Show words" above "Start pack", with 8px above and below the row. Another: in a contrast drill's row on a phone, "Start" stands at the left, under the text.
- **Fields.** `elevated` fill, 1px `control` edge, visible label above, help or error below, linked with `aria-describedby`. Placeholders show example input only and never replace a label. A drop-down is the `Select` component: our 18px chevron, 12px from the edge, never the browser's own arrow.
- **Focus.** 2px solid `fjord` outline, 2px offset, on `:focus-visible`, for every interactive element. When the app itself moves focus to a passage (prompt, answer), a 2px rule in the margin beside that passage replaces the outline. It is never removed or clipped, and never hidden under the grade row (WCAG 2.4.11).
- **Icons.** Lucide, 1.5px stroke, 18px, `currentColor`. Used in the rail and the bottom bar, for audio and for close, on the few buttons that add, download or lead to the chapters, and in search fields. In the rail and the bottom bar each shows what is behind it: a sun for Today, a dictionary for Words, a brain for Memory, stacked sheets for Decks, and the language sign for Finnish, the only language with a place of its own. Always with a text label or an accessible name. None in headings, lists or on the study sheet beyond audio and close.
- **Pictures.** Minimalist Nordic drawings that show the meaning of a word: flat shapes, no outline, no background, light from the upper left. Each `--pic-*` colour has a base, a shade and a tint, in light and dark. 96px on a phone and 128px from 640px, to the right of the answer or at the top right of the word's page, with nothing around them. One at a time, never moving, never in lists or headings, never as ornament. Before the answer only when the picture is itself the question: then it stands between the instruction and the gap, at the same size, and does not come again beside the answer.
- **Loading.** Local reads show nothing for the first 150ms, then hairline skeletons in the shape of the content, not animated. Enrichment shows the panel's real layout with the step being worked on.
- **Notices.** One line at the bottom of the sheet, in `role="status"`, with an undo where it applies. No toast stacks.

## 6. Motion

| Duration | Easing | Where |
|---|---|---|
| 0ms | none | Reveal, grading, next card, capture open and close, register toggle, search |
| 120ms | `ease-out-snappy` | Button press, focus ring |
| 180ms | `ease-out-snappy` | Popover, tooltip, tab indicator |
| 180ms | `ease-drawer` (`cubic-bezier(0.23, 1, 0.32, 1)`) | Remediation drawer, leech wizard |

Transitions name their properties. Hover effects live inside `@media (hover: hover) and (pointer: fine)`. Under `prefers-reduced-motion: reduce`, movement and scale are removed and opacity is kept. Nothing loops.

## 7. Keyboard

| Key | Action | Active when |
|---|---|---|
| `Space` | Reveal, or start from Today | Focus is on the sheet or page, not on a control |
| `Enter` | Submit a typed answer | In the answer field |
| `1` to `4` | Again, Hard, Good, Easy | After reveal, not in a text field |
| `1` to `4` | Choose an option in the decision tree or minimal pairs | Before reveal |
| `1` to `9` | Put a piece at the end of the sentence | Focus is inside a sentence builder, also in the field of a form |
| `Backspace` | Take the last piece back, or the one whose field is empty | Focus is inside a sentence builder, not in a field with text |
| `Enter` | Check the sentence | On the line of the sentence, or in the field of a form |
| `A`, `Shift+A` | Play at normal, slow speed | Not in a text field |
| `R` | Switch register | Not in a text field |
| `Z`, `Cmd/Ctrl+Z` | Undo the last grade | Not in a text field. `Cmd/Ctrl+Z` also in an answer field nothing has been typed into |
| `E` | Edit this card | After reveal |
| `D` | Mark as doubtful, or take the mark off | After reveal, and on a note page |
| `N`, `Cmd/Ctrl+K` | Capture | `N` outside text fields; `Cmd/Ctrl+K` anywhere |
| `[` | Narrow or widen the side rail | Not in a text field, outside review |
| `Cmd/Ctrl+S` | Save settings | On `/settings` when changes are pending |
| `?` | Shortcut list | Not in a text field |
| `Esc` | Close the top layer | Anywhere |

- Only the top layer receives shortcuts. With the drawer or capture open, nothing behind it reacts.
- A focused button, link or checkbox keeps `Space` and `Enter` for itself.
- On reveal, focus moves to the answer region, whose name is read out. On the next card, it moves to the prompt, or on a typed card straight into the answer field, which is described by the prompt. `Cmd/Ctrl+Z` in an answer field that is still empty undoes the last grade. The progress line is announced politely.
- In a text field, letters, digits and `Cmd+Z` belong to the field, except as the table says. No Finnish form holds a digit, so a builder may use them. After a typed answer is submitted, focus moves to the answer, so `1` to `4` work at once.
- Match on `event.key`, not `event.code`: `?`, `[` and `Z` sit in different places on Finnish and English keyboards.
- Single-character shortcuts can be turned off in settings (WCAG 2.1.4, level A). The `Cmd/Ctrl` versions keep working.
- `Cmd+K` is ignored while text is being composed (`event.isComposing`).
- Opening a layer moves focus into it, focus stays inside, and closing returns focus to where it was.

## 8. Words in the interface

- Name things as the learner would: "cards", "chapters", "days to 90% recall". Technical terms such as FSRS appear only in Memory settings.
- Buttons say what happens: "Add 3 cards", not "Submit".
- Errors say what happened and what to do: "Couldn't reach the speech service. Playing the saved recording instead."
- Kirjakieli and puhekieli are "standard" and "spoken". Neither is "correct".
- No praise, streaks, exclamation marks or em dashes. No emoji.

## 9. Ban list

`pnpm audit:ui` fails on any of these in `src/`. Rules marked "review" are also checked by eye in the screenshot audit.

| Id | Banned | How it is caught |
|---|---|---|
| S01 | Gradients of any kind, blobs, glows | CSS and class scan: `gradient`, `bg-linear`, `bg-radial`, `bg-conic`, coloured `shadow` |
| S02 | `backdrop-blur`, `backdrop-filter` | Class and CSS scan |
| S03 | Any font other than the three families (Inter, Roboto, Arial, Open Sans, Montserrat, Space Grotesk by name) | CSS scan and an e2e check of computed fonts |
| S04 | `#000`, `#fff`, `black`, `white`, any hex, rgb, hsl or oklch outside `tokens.css` | CSS and AST scan |
| S05 | Emoji in source strings | Scan for `\p{Extended_Pictographic}` (digits do not match) in `src/` outside `src/content` |
| S06 | Card grids and nested boxes | Review; also flags `shadow-*` except `shadow-layer` |
| S07 | `transition-all`, `animate-bounce`, `animate-pulse`, `ease-in`, infinite animation | Class and CSS scan |
| S08 | `outline-none` or `outline: none` with no `:focus-visible` replacement in the same rule | CSS and AST scan |
| S09 | `uppercase`, `text-transform: uppercase`, `bg-clip-text` | Class and CSS scan |
| S10 | "Loading" as the only content of an element; spinners | JSX string scan |
| S11 | `placeholder` on a field without a label | AST rule |
| S12 | Em dash in interface strings | JSX string scan outside `src/content` |
| S13 | Tailwind default palette names and arbitrary values (`text-[13px]`, `bg-[...]`) | Class scan |
| S14 | Fractional spacing half-steps (`.25`, `.5`, `.75`) on spacing or sizing utilities | Class scan |

A new exception needs a line in the audit's allowlist with a reason. The allowlist starts empty.
