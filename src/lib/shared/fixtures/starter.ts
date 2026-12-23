/**
 * Twelve hand-written notes for trying the study loop in Phase 2.
 * They are loaded into development and test databases only, never into the real one.
 */
import type { CardAnswer, CardPrompt, Example, Mode, RuleNote, Track } from '../card'

export type StarterCard = { mode: Mode; prompt: CardPrompt; answer: CardAnswer }
export type StarterNote = {
  key: string
  track: Track
  kind: 'word' | 'phrase' | 'concept'
  collection: string
  lemma: string
  cards: StarterCard[]
}

const ex = (standard: string, spoken: string | null, gloss: string | null): Example => ({ standard, spoken, regional: null, gloss })

type Typed = {
  text: string
  cue: string | null
  gloss: string | null
  accept: string[]
  reject?: { text: string; reason: string }[]
  lemma?: string
  features?: Record<string, string>
  form?: string
  note: RuleNote
  examples: Example[]
}
const typed = (lang: Track, instruction: string, c: Typed): StarterCard => ({
  mode: 'typed',
  prompt: { lang, instruction, text: c.text, cue: c.cue, gloss: c.gloss },
  answer: {
    lang,
    display: c.accept[0] ?? '',
    accept: c.accept,
    reject: c.reject ?? [],
    lemma: c.lemma ?? null,
    features: c.features ?? null,
    form: c.form ?? null,
    note: c.note,
    examples: c.examples,
  },
})
const flip = (lang: Track, instruction: string, text: string, answerLang: Track, display: string, note: RuleNote | null, examples: Example[], form: string | null = null): StarterCard => ({
  mode: 'flip',
  prompt: { lang, instruction, text, cue: null, gloss: null },
  answer: { lang: answerLang, display, accept: [display], reject: [], lemma: null, features: null, form, note, examples },
})

const FILL = 'Type the missing form'
const MEANING = 'What does this mean, and how is it used?'

const table: RuleNote = {
  text: 'The adessive *-lla* closes the last syllable of the stem, so it takes the weak grade: *t* becomes *d*. Compare the partitive, where the syllable stays open and *t* remains.',
  contrast: { a: 'pöydällä', aGloss: 'on the table', b: 'pöytää', bGloss: 'table (partitive)' },
}
const waiting: RuleNote = {
  text: '*Odottaa* takes its object in the partitive, because waiting has no end point of its own. The same goes for *auttaa*, *rakastaa* and *pelätä*.',
  contrast: { a: 'Odotan bussia.', aGloss: 'I’m waiting for the bus.', b: 'Näen bussin.', bGloss: 'I can see the bus.' },
}

export const STARTER_NOTES: StarterNote[] = [
  {
    key: 'fi.poyta.adessive', track: 'fi', kind: 'word', collection: 'Case endings and gradation', lemma: 'pöytä',
    cards: [
      typed('fi', FILL, {
        text: 'Kirja on ___.', cue: 'pöytä', gloss: 'The book is on the table.',
        accept: ['pöydällä'],
        reject: [{ text: 'pöydässä', reason: 'This is the inessive: inside the table, or part of it. On a surface is *-lla*.' }],
        lemma: 'pöytä', features: { SIJAMUOTO: 'ulkoolento', NUMBER: 'singular' }, form: '*pöytä*, adessive, *t→d*',
        note: table, examples: [ex('Avaimet ovat pöydällä.', null, 'The keys are on the table.')],
      }),
      flip('fi', MEANING, 'pöydällä', 'en', 'on the table', table, [ex('Kirja on pöydällä.', null, 'The book is on the table.')], '*pöytä*, adessive, *t→d*'),
    ],
  },
  {
    key: 'fi.osoite.inessive', track: 'fi', kind: 'word', collection: 'Case endings and gradation', lemma: 'osoite',
    cards: [
      typed('fi', FILL, {
        text: 'Asumme samassa ___.', cue: 'osoite', gloss: 'We live at the same address.',
        accept: ['osoitteessa'],
        lemma: 'osoite', features: { SIJAMUOTO: 'sisaolento', NUMBER: 'singular' }, form: '*osoite*, inessive, *t→tt*',
        note: {
          text: 'Words like *osoite* turn gradation around. The basic form has the weak grade, and the endings bring out the strong one, with a long *e* before them.',
          contrast: { a: 'osoite : osoitteessa', aGloss: 'weak, then strong', b: 'pöytä : pöydässä', bGloss: 'strong, then weak', remark: true },
        },
        examples: [ex('Asumme samassa osoitteessa.', 'Me asutaan samassa osotteessa.', 'We live at the same address.')],
      }),
    ],
  },
  {
    key: 'fi.object.total.loppuun', track: 'fi', kind: 'concept', collection: 'The object', lemma: 'omena',
    cards: [
      typed('fi', FILL, {
        text: 'Söin ___ loppuun.', cue: 'omena', gloss: 'I finished the apple.',
        accept: ['omenan'],
        reject: [{ text: 'omenaa', reason: 'The partitive leaves the eating unfinished. *Loppuun* says that it was finished.' }],
        lemma: 'omena', features: { SIJAMUOTO: 'omanto', NUMBER: 'singular' }, form: '*omena*, total object *-n*',
        note: {
          text: 'A finished action on a whole thing takes the total object, which ends in *-n* in the singular here. An action still going on, or on part of something, takes the partitive.',
          contrast: { a: 'Söin omenan.', aGloss: 'I ate the apple.', b: 'Söin omenaa.', bGloss: 'I was eating the apple, or ate some of it.' },
        },
        examples: [ex('Söin omenan loppuun.', 'Mä söin sen omenan loppuun.', 'I finished the apple.')],
      }),
    ],
  },
  {
    key: 'fi.odottaa.partitive', track: 'fi', kind: 'word', collection: 'The object', lemma: 'odottaa',
    cards: [
      typed('fi', FILL, {
        text: 'Odotan ___.', cue: 'bussi', gloss: 'I’m waiting for the bus.',
        accept: ['bussia'],
        reject: [{ text: 'bussin', reason: '*Odottaa* takes the partitive, however definite the bus is.' }],
        lemma: 'bussi', features: { SIJAMUOTO: 'osanto', NUMBER: 'singular' }, form: '*bussi*, partitive',
        note: waiting, examples: [ex('Odotan bussia.', 'Mä ootan bussia.', 'I’m waiting for the bus.')],
      }),
      flip('fi', MEANING, 'odottaa', 'en', 'to wait for, to expect', waiting, [ex('Odotan ystävää.', 'Mä ootan kaveria.', 'I’m waiting for a friend.')], 'verb type 1, + partitive'),
    ],
  },
  {
    key: 'fi.tavata.meet', track: 'fi', kind: 'word', collection: 'Case endings and gradation', lemma: 'tavata',
    cards: [
      typed('fi', FILL, {
        text: '___ ystävän huomenna.', cue: 'tavata', gloss: 'I’m meeting a friend tomorrow.',
        accept: ['tapaan'],
        reject: [{ text: 'tavaan', reason: 'A real form, but of the other verb *tavata*: to spell out, to read syllable by syllable.' }],
        lemma: 'tavata', features: { TENSE: 'present_simple', PERSON: '1', NUMBER: 'singular' }, form: '*tavata*, verb type 4, *v→p*',
        note: {
          text: 'Type 4 verbs have the weak grade in the basic form and the strong grade in the personal forms: *tavata*, *tapaan*. The verb for spelling out looks the same in the dictionary but does not change.',
          contrast: { a: 'Tapaan ystävän.', aGloss: 'I’m meeting a friend.', b: 'Tavaan sanan.', bGloss: 'I spell out the word.' },
        },
        examples: [ex('Tapaan ystävän huomenna.', 'Mä tapaan kaverin huomenna.', 'I’m meeting a friend tomorrow.')],
      }),
    ],
  },
  {
    key: 'fi.tykata.elative', track: 'fi', kind: 'word', collection: 'Everyday spoken Finnish', lemma: 'tykätä',
    cards: [
      flip('fi', MEANING, 'tykätä', 'en', 'to like (informal)', {
        text: 'What you like goes in the elative, *-sta* or *-stä*. *Pitää* works the same way, and is the usual choice in writing.',
        contrast: null,
      }, [ex('Pidän kahvista.', 'Mä tykkään kahvista.', 'I like coffee.')], 'verb type 4, + elative'),
    ],
  },
  {
    key: 'fi.kerrostalo', track: 'fi', kind: 'word', collection: 'Everyday spoken Finnish', lemma: 'kerrostalo',
    cards: [
      flip('fi', MEANING, 'kerrostalo', 'en', 'block of flats', null, [ex('Asun kerrostalossa.', 'Mä asun kerrostalossa.', 'I live in a block of flats.')], '*kerros* + *talo*'),
    ],
  },
  {
    key: 'fi.spoken.third-infinitive', track: 'fi', kind: 'concept', collection: 'Everyday spoken Finnish', lemma: 'mennä',
    cards: [
      flip('fi', 'Say this in standard Finnish', 'Mä meen nukkuun.', 'fi', 'Minä menen nukkumaan.', {
        text: 'Spoken Finnish often shortens the ending *-maan* to a long vowel: *nukkumaan* becomes *nukkuun*. This happens when the stem ends in one short vowel, as in *nukku-*. A stem ending in two vowels, as in *syö-*, keeps the whole ending: *syömään*.',
        contrast: { a: 'Mä meen nukkuun.', aGloss: 'I’m going to bed.', b: 'Mä meen syömään.', bGloss: 'I’m going to eat.' },
      }, [ex('Menen nukkumaan.', 'Mä meen nukkuun.', 'I’m going to bed.')]),
    ],
  },
  {
    key: 'en.suggest.hedge', track: 'en', kind: 'word', collection: 'English: strength of claims', lemma: 'suggest',
    cards: [
      typed('en', 'Type a verb that fits the strength of the evidence', {
        text: 'The data ___ that sleep affects recall, but the sample was small.', cue: 's…', gloss: null,
        accept: ['suggest', 'suggests', 'suggested'],
        reject: [{ text: 'show', reason: '*Show* claims more than a small sample can support.' }],
        note: {
          text: '*Suggest* marks evidence that points one way without settling the matter. *Demonstrate* and *show* present the matter as settled, which clashes with a small sample.',
          contrast: { a: 'The data suggest a link.', aGloss: 'open to revision', b: 'The data demonstrate a link.', bGloss: 'presented as established', remark: true },
        },
        examples: [ex('These findings suggest, but do not prove, a causal link.', null, null)],
      }),
    ],
  },
  {
    key: 'en.make-a-case', track: 'en', kind: 'phrase', collection: 'English: strength of claims', lemma: 'make a case',
    cards: [
      typed('en', 'Type the verb that goes with "case"', {
        text: 'She ___ a compelling case for delay.', cue: 'm…', gloss: null,
        accept: ['made', 'makes', 'presented', 'presents', 'put forward', 'puts forward'],
        reject: [{ text: 'did', reason: '*Case* goes with *make*, *present* or *put forward*, not with *do*.' }],
        note: {
          text: 'You *make a case for* something: you argue that it should happen. *Compelling*, *strong* and *persuasive* are the usual adjectives.',
          contrast: { a: 'make a case for delay', aGloss: 'argue in favour of it', b: 'have a case', bGloss: 'have good grounds, often legal' },
        },
        examples: [ex('The report makes a strong case for reform.', null, null)],
      }),
    ],
  },
  {
    key: 'en.foregone-conclusion', track: 'en', kind: 'phrase', collection: 'English: idiom and register', lemma: 'a foregone conclusion',
    cards: [
      flip('en', MEANING, 'a foregone conclusion', 'en', 'a result that is certain before it happens', {
        text: 'It describes an outcome, not an opinion. It often hints that the process was a formality.',
        contrast: { a: 'The vote was a foregone conclusion.', aGloss: 'the result was never in doubt', b: 'He jumped to a conclusion.', bGloss: 'he decided too early' },
      }, [ex('With no other candidates, her election was a foregone conclusion.', null, null)]),
    ],
  },
  {
    key: 'en.table-a-motion', track: 'en', kind: 'phrase', collection: 'English: idiom and register', lemma: 'to table a motion',
    cards: [
      flip('en', 'What does this mean in Britain, and in the United States?', 'to table a motion', 'en', 'Britain: to put it forward. United States: to set it aside.', {
        text: 'The two uses are opposites. In mixed company, *put forward* and *postpone* are safer.',
        contrast: { a: 'They tabled the motion on Monday.', aGloss: 'Britain: discussion began', b: 'They tabled the motion on Monday.', bGloss: 'United States: discussion stopped', remark: true },
      }, [ex('The opposition tabled an amendment.', null, null)]),
    ],
  },
]
