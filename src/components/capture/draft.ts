/**
 * What the capture panel holds between keystrokes, and how it becomes the notes that are accepted.
 * All of it is kept in the browser, so that Esc, a reload or an error never loses typed text.
 */
import { z } from 'zod'
import { CaptureKind, DraftNote, type CaptureView, type Suggestion } from '~/lib/shared/capture'
import { Track } from '~/lib/shared/card'
import type { NoteCard } from '~/lib/shared/content'

const EditCard = z.object({ ticked: z.boolean(), question: z.string(), answer: z.string() })
const EditNote = z.object({ base: DraftNote, warnings: z.array(z.object({ form: z.string(), card: z.number().nullable(), where: z.string() })), lemma: z.string(), gloss: z.string(), spoken: z.string(), cards: z.array(EditCard) })
export type EditNote = z.infer<typeof EditNote>

const Manual = z.object({
  track: Track,
  word: z.string(),
  pos: z.string().default(''),
  meaning: z.string(),
  spoken: z.string(),
  note: z.string(),
  sentence: z.string(),
  sentenceSpoken: z.string(),
  sentenceMeaning: z.string(),
  recognise: z.boolean(),
  produce: z.boolean(),
  own: z.array(z.object({ question: z.string(), answer: z.string() })),
})
export type Manual = z.infer<typeof Manual>

export const Kept = z.object({
  text: z.string(),
  /** The open capture this text was saved as. */
  id: z.string().nullable(),
  /** Set only when the user corrected what was recognised. */
  kind: CaptureKind.nullable(),
  edits: z.array(EditNote).nullable(),
  manual: Manual.nullable(),
})
export type Kept = z.infer<typeof Kept>
export const EMPTY: Kept = { text: '', id: null, kind: null, edits: null, manual: null }

const KEY = 'vire-capture'

export function readKept(): Kept {
  try {
    const parsed = Kept.safeParse(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
    return parsed.success ? parsed.data : EMPTY
  } catch {
    return EMPTY
  }
}

export function writeKept(kept: Kept) {
  try {
    if (kept.text === '' && kept.id === null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, JSON.stringify(kept))
  } catch {
    // Storage can be refused. The capture itself is still saved on the server once looked up.
  }
}

export const editsFrom = (suggestions: Suggestion[]): EditNote[] =>
  suggestions.map(({ note, warnings, selected }) => ({
    base: note,
    warnings,
    lemma: note.lemma,
    gloss: note.gloss ?? '',
    spoken: note.detail.spoken ?? '',
    cards: note.cards.map((card, i) => ({ ticked: selected[i] ?? false, question: card.prompt.text, answer: card.answer.display })),
  }))

export function manualFrom({ kind, text, analysis, source }: Pick<CaptureView, 'kind' | 'text' | 'analysis' | 'source'>): Manual {
  const sentence = kind === 'fi-text'
  const baseWord =
    kind === 'fi-word' && analysis?.lemma
      ? analysis.lemma
      : sentence || kind === 'link' || text.length > 200
        ? ''
        : text
  const noteParts: string[] = []
  if (analysis?.form && kind === 'fi-word' && analysis.lemma && analysis.lemma !== text.trim()) {
    noteParts.push(`Captured form: ${text.trim()} (${analysis.form}).`)
  }
  if (source) noteParts.push(`Source: ${source}`)
  return {
    track: kind === 'en-item' ? 'en' : 'fi',
    word: baseWord,
    pos: analysis?.pos ?? '',
    meaning: '',
    spoken: '',
    note: noteParts.join(' '),
    sentence: sentence && text.length <= 600 ? text : '',
    sentenceSpoken: '',
    sentenceMeaning: '',
    recognise: true,
    produce: true,
    own: [],
  }
}

/** What was filled in for one kind of capture, for another kind of the same text. What the user changed stays as it is. */
export function carried(manual: Manual, from: Pick<CaptureView, 'kind' | 'text' | 'analysis' | 'source'>, to: Pick<CaptureView, 'kind' | 'text' | 'analysis' | 'source'>): Manual {
  const [old, fresh] = [manualFrom(from), manualFrom(to)]
  return {
    ...manual,
    track: fresh.track,
    word: manual.word === old.word ? fresh.word : manual.word,
    pos: manual.pos === old.pos ? fresh.pos : manual.pos,
    sentence: manual.sentence === old.sentence ? fresh.sentence : manual.sentence,
  }
}

export type Built = { ok: true; notes: DraftNote[] } | { ok: false; message: string }
const refuse = (message: string): Built => ({ ok: false, message })

/** How many cards "Add" would add. */
export const ticked = (edits: EditNote[]) => edits.reduce((n, e) => n + e.cards.filter((c) => c.ticked).length, 0)
export const manualCount = (m: Manual) => Number(m.recognise) + Number(m.produce) + m.own.length

function changed(card: NoteCard, question: string, answer: string): NoteCard {
  const same = answer === card.answer.display
  return {
    mode: card.mode,
    prompt: { ...card.prompt, text: question },
    answer: same
      ? card.answer
      : // A new answer is the only accepted one, and what was said about the old one no longer holds.
        { ...card.answer, display: answer, accept: [answer], reject: card.answer.reject.filter((r) => r.text !== answer), lemma: null, features: null },
  }
}

/** A note with no card ticked is left out: the server saves whatever is sent. */
export function buildNotes(edits: EditNote[]): Built {
  const notes: DraftNote[] = []
  for (const edit of edits) {
    if (!edit.cards.some((c) => c.ticked)) continue
    const lemma = edit.lemma.trim()
    if (!lemma) return refuse('A word or title is empty. Fill it in, or untick its cards.')
    const cards: NoteCard[] = []
    for (const [i, card] of edit.cards.entries()) {
      const original = edit.base.cards[i]
      if (!card.ticked || !original) continue
      const question = card.question.trim()
      const answer = card.answer.trim()
      if (!question || !answer) return refuse(`A card of “${lemma}” has an empty question or answer.`)
      cards.push(changed(original, question, answer))
    }
    const parsed = DraftNote.safeParse({ ...edit.base, lemma, gloss: edit.gloss.trim() || null, detail: { ...edit.base.detail, spoken: edit.spoken.trim() || null }, cards })
    if (!parsed.success) return refuse(`Something in “${lemma}” is too long. Shorten it and add again.`)
    notes.push(parsed.data)
  }
  if (notes.length === 0) return refuse('No card is ticked.')
  if (notes.length > 10) return refuse('At most 10 items can be added at once. Untick some.')
  return { ok: true, notes }
}

export function buildManual(m: Manual, kind: CaptureKind): Built {
  const word = m.word.trim()
  const meaning = m.meaning.trim()
  const { track } = m
  if (!word) return refuse('Fill in the word, phrase or title.')
  if ((m.recognise || m.produce) && !meaning) return refuse('Fill in the meaning, or untick the two cards made from it.')
  const card = (mode: 'flip' | 'typed', prompt: { lang: 'fi' | 'en'; instruction: string; text: string }, lang: 'fi' | 'en', display: string): NoteCard => ({
    mode,
    prompt: { ...prompt, cue: null, gloss: null },
    answer: { lang, display, accept: [display], reject: [], lemma: null, features: null, form: null, note: null, examples: [] },
  })
  const cards: NoteCard[] = []
  if (m.recognise) cards.push(card('flip', { lang: track, instruction: 'What does this mean?', text: word }, 'en', meaning))
  if (m.produce) cards.push(card('typed', { lang: 'en', instruction: track === 'fi' ? 'Write it in Finnish' : 'Write the word or phrase', text: meaning }, track, word))
  for (const own of m.own) {
    const question = own.question.trim()
    const answer = own.answer.trim()
    if (!question || !answer) return refuse('A card of your own has an empty question or answer.')
    cards.push(card('typed', { lang: question.includes('___') ? track : 'en', instruction: 'Type the answer', text: question }, track, answer))
  }
  if (cards.length === 0) return refuse('Tick a card, or add one of your own.')
  if (cards.length > 5) return refuse('One item can have at most 5 cards.')
  const sentence = m.sentence.trim()
  const parsed = DraftNote.safeParse({
    track,
    kind: kind === 'concept' ? 'concept' : /\s/.test(word) ? 'phrase' : 'word',
    lemma: word,
    pos: m.pos.trim() || null,
    cefr: null,
    gloss: meaning || null,
    detail: {
      nuance: m.note.trim() || null,
      spoken: track === 'fi' ? m.spoken.trim() || null : null,
      forms: [],
      examples: sentence
        ? [{ standard: sentence, spoken: track === 'fi' ? m.sentenceSpoken.trim() || null : null, regional: null, gloss: m.sentenceMeaning.trim() || null }]
        : [],
    },
    cards,
  })
  return parsed.success ? { ok: true, notes: [parsed.data] } : refuse('Something is too long. A line can hold 600 characters.')
}
