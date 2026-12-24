/**
 * Turns model output into suggestions: cleaned, cut to length, and with every Finnish form put to
 * the analyser. Nothing here is saved; the user decides.
 */
import type { FinnishAnalyzer } from '~/lib/nlp/finnish-analyzer'
import { explainSpoken, spokenChanges } from '~/lib/nlp/spoken'
import { normalize } from '~/lib/nlp/normalize'
import { splitForms, type CardAnswer, type Example, type RuleNote, type Track } from '~/lib/shared/card'
import { DraftNote, type FormWarning, type Suggestion } from '~/lib/shared/capture'
import type { NoteCard, NoteDetail } from '~/lib/shared/content'
import { wordsIn } from './recognise'
import type { ConceptItem, EnglishItem, FinnishItem, ProductionCard, RecognitionCard } from './schemas'

/** One line without control or formatting characters, at most `max` long. */
export function clean(text: string, max = 600): string {
  const plain = text.replace(/\s+/gu, ' ').replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, '').trim()
  return plain.length > max ? `${plain.slice(0, max - 1).replace(/[\ud800-\udbff]$/u, '').trimEnd()}…` : plain
}
export const orNull = (text: string | null | undefined, max = 600) => (text ? clean(text, max) || null : null)
const firstWords = (text: string, count: number) => {
  const words = text.split(' ')
  return words.length > count ? `${words.slice(0, count).join(' ')}…` : text
}

/** True if the text shows the answer as whole words. */
export function gives(text: string, answer: string): boolean {
  const bare = (s: string) => ` ${wordsIn(normalize(s)).join(' ')} `
  const wanted = bare(answer)
  return wanted.trim() !== '' && bare(text).includes(wanted)
}

const FEATURES = ['SIJAMUOTO', 'NUMBER', 'PERSON', 'TENSE', 'MOOD', 'PARTICIPLE', 'COMPARISON', 'POSSESSIVE']

/** What the analyser must find in an unlisted answer: only when there is one reading to go by. */
function expected(answer: string, lemma: string, analyzer: FinnishAnalyzer | null): Pick<CardAnswer, 'lemma' | 'features'> {
  const readings = (analyzer?.analyse(answer) ?? []).filter((a) => a.lemma === lemma)
  const [first] = readings
  if (!first || readings.length > 1) return { lemma: null, features: null }
  const features = Object.fromEntries(Object.entries(first.features).filter(([name]) => FEATURES.includes(name)))
  return Object.keys(features).length > 0 ? { lemma, features } : { lemma: null, features: null }
}

export type Shared = { track: Track; lemma: string; note: RuleNote | null; examples: Example[]; analyzer: FinnishAnalyzer | null }

export function produce(card: ProductionCard, shared: Shared): NoteCard | null {
  const answer = clean(card.answer)
  if (!answer) return null
  const gap = orNull(card.gapSentence)
  if (gap && gives(gap, answer)) return null
  const meaning = orNull(card.meaning)
  const hint = meaning && !gives(meaning, answer) ? meaning : null
  const text = gap ?? hint
  if (!text) return null
  const cue = orNull(card.cue)
  const also = card.alsoAccept.map((a) => clean(a)).filter((a) => a !== '' && a !== answer).slice(0, 10)
  return {
    mode: 'typed',
    prompt: { lang: gap ? shared.track : 'en', instruction: clean(card.instruction) || 'Answer', text, cue: cue && !gives(cue, answer) ? cue : null, gloss: gap ? hint : null },
    answer: {
      lang: shared.track,
      display: answer,
      accept: [answer, ...also],
      reject: [],
      ...(shared.track === 'fi' ? expected(answer, shared.lemma, shared.analyzer) : { lemma: null, features: null }),
      form: null,
      note: shared.note,
      examples: shared.examples,
    },
  }
}

function flip(lang: Track, instruction: string, shown: string, meaning: string, shared: Shared): NoteCard | null {
  if (!shown || !meaning) return null
  return {
    mode: 'flip',
    prompt: { lang, instruction: instruction || 'What does this mean?', text: shown, cue: null, gloss: null },
    answer: { lang: 'en', display: meaning, accept: [meaning], reject: [], lemma: null, features: null, form: null, note: shared.note, examples: shared.examples },
  }
}

/** At least two cards must ask for production (REQ-009), or the whole item is dropped. */
function cardsOf(item: { production: ProductionCard[]; recognition: RecognitionCard[] }, shared: Shared, extra: (NoteCard | null)[] = []): NoteCard[] {
  const made = item.production.map((c) => produce(c, shared)).filter((c) => c !== null)
  if (made.length < 2) return []
  const seen = item.recognition.map((c) => flip(shared.track, clean(c.instruction), clean(c.shown), clean(c.meaning), shared))
  return [...made, ...[...seen, ...extra].filter((c) => c !== null)].slice(0, 5)
}

const detailOf = (some: Partial<NoteDetail>): NoteDetail => ({ nuance: null, spoken: null, forms: [], examples: [], strength: null, register: null, collocations: [], near: [], ...some })

type Sink = (form: string, card: number | null, where: string) => void

const knows = (word: string, analyzer: FinnishAnalyzer) =>
  [word, word.toLowerCase(), word.charAt(0).toUpperCase() + word.slice(1)].some((w) => analyzer.analyse(w).length > 0)

/** The words of a Finnish string that the analyser does not know. */
export const unknownWords = (text: string, analyzer: FinnishAnalyzer): string[] => wordsIn(text.replaceAll('___', ' ')).filter((w) => !knows(w, analyzer))

/** Every Finnish string of a note is read word by word. */
function checkForms(note: DraftNote, analyzer: FinnishAnalyzer, warn: Sink) {
  const known = (word: string) => knows(word, analyzer)
  const standard = (text: string | null | undefined, card: number | null, where: string) => {
    for (const word of wordsIn(text ?? '')) if (!known(word)) warn(word, card, where)
  }
  /** A spoken string is fine as a whole if the rules lead to it from the standard one. */
  const spoken = (text: string | null | undefined, from: string | null, card: number | null, where: string) => {
    if (!text || (from && spokenChanges(from, text, { regional: false, analyzer }))) return
    for (const word of wordsIn(text)) if (!known(word) && explainSpoken(word, undefined, analyzer) === null) warn(word, card, where)
  }
  const marked = (text: string | null | undefined, card: number | null, where: string) => {
    // Endings and changes, such as *-lla* and *t→d*, are not words.
    for (const part of splitForms(text ?? '')) if (part.form && !/^-|→/u.test(part.text.trim())) standard(part.text, card, where)
  }
  const examples = (list: Example[], card: number | null) => {
    for (const e of list) {
      standard(e.standard, card, 'example')
      spoken(e.spoken, e.standard, card, 'spoken example')
    }
  }

  if (note.kind !== 'concept') standard(note.lemma, null, 'lemma')
  spoken(note.detail.spoken, note.lemma, null, 'spoken form')
  for (const f of note.detail.forms) standard(f.form, null, `form: ${f.label}`)
  examples(note.detail.examples, null)
  marked(note.detail.nuance, null, 'explanation')
  note.cards.forEach((card, i) => {
    if (card.prompt.lang === 'fi') standard(card.prompt.text.replaceAll('___', ' '), i, 'question')
    if (card.prompt.lang === 'fi') standard(card.prompt.cue, i, 'cue')
    if (card.answer.lang === 'fi') for (const a of card.answer.accept) standard(a, i, 'answer')
    examples(card.answer.examples, i)
    const { note: rule } = card.answer
    marked(rule?.text, i, 'note')
    standard(rule?.contrast?.a, i, 'contrast')
    standard(rule?.contrast?.b, i, 'contrast')
  })
}

function suggestion(value: unknown, analyzer: FinnishAnalyzer | null): Suggestion[] {
  // The same schema the accepted note must pass, so that nothing unfit is stored.
  const parsed = DraftNote.safeParse(value)
  if (!parsed.success || parsed.data.cards.length === 0) return []
  const note = parsed.data
  const warnings: FormWarning[] = []
  if (note.track === 'fi') {
    const warn: Sink = (form, card, where) => {
      if (!warnings.some((w) => w.form === form && w.card === card)) warnings.push({ form: clean(form), card, where })
    }
    if (analyzer) checkForms(note, analyzer, warn)
    else warn(note.lemma, null, 'not checked: the analyser is not available')
  }
  // A lemma that is not a word puts every card in doubt.
  const lemma = warnings.some((w) => w.card === null && (w.where === 'lemma' || w.where.startsWith('not checked')))
  return [{ note, warnings: warnings.slice(0, 40), selected: note.cards.map((_, i) => !lemma && !warnings.some((w) => w.card === i)) }]
}

export function finnishSuggestion(item: FinnishItem, analyzer: FinnishAnalyzer | null): Suggestion[] {
  const lemma = clean(item.lemma)
  const sentence = clean(item.standardSentence)
  const examples: Example[] = sentence ? [{ standard: sentence, spoken: orNull(item.spokenSentence), regional: null, gloss: orNull(item.sentenceMeaning) }] : []
  const shared: Shared = { track: 'fi', lemma, note: null, examples, analyzer }
  return suggestion(
    {
      track: 'fi',
      kind: wordsIn(lemma).length > 1 ? 'phrase' : 'word',
      lemma,
      pos: orNull(item.partOfSpeech, 60),
      cefr: item.level,
      gloss: orNull(item.gloss),
      detail: detailOf({
        nuance: orNull(item.nuance, 1200),
        spoken: orNull(item.spokenLemma),
        forms: item.forms.map((f) => ({ label: clean(f.label, 80), form: clean(f.form, 120) })).filter((f) => f.label && f.form).slice(0, 12),
        examples,
      }),
      cards: cardsOf(item, shared),
    },
    analyzer,
  )
}

export function englishSuggestion(item: EnglishItem): Suggestion[] {
  const lemma = clean(item.expression)
  const example = clean(item.example)
  const examples: Example[] = example ? [{ standard: example, spoken: null, regional: null, gloss: null }] : []
  const shared: Shared = { track: 'en', lemma, note: null, examples, analyzer: null }
  const before = clean(item.upgrade.sentence)
  const after = clean(item.upgrade.improved)
  const upgrade: NoteCard | null =
    before && after
      ? {
          mode: 'upgrade',
          prompt: { lang: 'en', instruction: 'Improve the sentence', text: before, cue: null, gloss: null },
          answer: { lang: 'en', display: after, accept: [after], reject: [], lemma: null, features: null, form: null, note: null, examples },
        }
      : null
  const pron = orNull(item.pronunciation, 200)
  return suggestion(
    {
      track: 'en',
      kind: wordsIn(lemma).length > 1 ? 'phrase' : 'word',
      lemma,
      pos: orNull(item.partOfSpeech, 60),
      cefr: item.level,
      gloss: orNull(item.meaning),
      detail: detailOf({
        nuance: orNull(item.nuance, 1200),
        examples,
        strength: orNull(item.strength),
        register: orNull(item.register),
        collocations: item.collocations.map((c) => clean(c, 200)).filter(Boolean).slice(0, 4),
        near: item.nearSynonyms.map((n) => ({ text: clean(n.text, 200), difference: clean(n.difference) })).filter((n) => n.text && n.difference).slice(0, 4),
        ...(pron && wordsIn(lemma).length <= 4 ? { pronunciation: { respelling: pron.toLowerCase() } } : {}),
      }),
      cards: cardsOf(item, shared, [upgrade]),
    },
    null,
  )
}

export function conceptSuggestion(item: ConceptItem, analyzer: FinnishAnalyzer | null): Suggestion[] {
  const title = clean(item.title, 200)
  const explanation = clean(firstWords(clean(item.explanation, 1200), 150), 900)
  const pairs = item.contrasts.map((c) => ({ a: clean(c.a), aGloss: orNull(c.aMeaning), b: clean(c.b), bGloss: orNull(c.bMeaning) })).filter((c) => c.a && c.b).slice(0, 2)
  const examples: Example[] = pairs.flatMap((p) => [
    { standard: p.a, spoken: null, regional: null, gloss: p.aGloss },
    { standard: p.b, spoken: null, regional: null, gloss: p.bGloss },
  ])
  const note: RuleNote | null = explanation ? { text: explanation, contrast: pairs[0] ?? null } : null
  const shared: Shared = { track: 'fi', lemma: title, note, examples, analyzer }
  const other = clean(item.confusedWith, 200)
  const how = clean(item.howToTell)
  return suggestion(
    {
      track: 'fi',
      kind: 'concept',
      lemma: title,
      pos: null,
      cefr: item.level,
      gloss: null,
      detail: detailOf({ nuance: explanation || null, examples, near: other && how ? [{ text: other, difference: how }] : [] }),
      cards: cardsOf(item, shared),
    },
    analyzer,
  )
}
