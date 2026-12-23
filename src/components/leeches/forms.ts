/** Turns the wizard's forms into a change to save, or says what is missing. Pure. */
import { Example } from '~/lib/shared/card'
import type { NoteCard } from '~/lib/shared/content'
import { Reformulation, type LeechView } from '~/lib/shared/remediation'
import { readEdit, type EditField } from '../review/edit'

/** One card as the form holds it. */
export type CardFields = Record<EditField, string> & { mode: NoteCard['mode'] }

export const fieldsOf = ({ mode, prompt, answer }: NoteCard): CardFields => ({
  mode,
  instruction: prompt.instruction,
  text: prompt.text,
  cue: prompt.cue ?? '',
  gloss: prompt.gloss ?? '',
  display: answer.display,
  accept: answer.accept.join('\n'),
  form: answer.form ?? '',
  note: answer.note?.text ?? '',
})

/** A simpler card starts from the present one. A card with choices becomes a recall card, since the choices would be the same. */
export function simplerFrom(card: NoteCard): NoteCard {
  if (card.mode === 'flip' || card.mode === 'typed') return card
  const prompt = { ...card.prompt }
  delete prompt.options
  return { mode: 'flip', prompt, answer: card.answer }
}

export type Built = { ok: true; change: Reformulation } | { ok: false; message: string }

const refuse = (message: string): Built => ({ ok: false, message })

function read(base: NoteCard, fields: CardFields) {
  const card = { ...base, mode: fields.mode }
  return readEdit(card, (name) => fields[name])
}

export function buildCue(card: NoteCard, fields: CardFields): Built {
  if (!fields.cue.trim()) return refuse('Write the cue that tells the right answer from the wrong one.')
  const next = read(card, fields)
  return next.ok ? { ok: true, change: { kind: 'cue', prompt: next.prompt, answer: next.answer } } : refuse(next.message)
}

export function buildSplit(cards: { base: NoteCard; fields: CardFields }[]): Built {
  const out: NoteCard[] = []
  for (const [i, { base, fields }] of cards.entries()) {
    const next = read(base, fields)
    if (!next.ok) return refuse(`Card ${i + 1}: ${next.message}`)
    out.push({ mode: fields.mode, prompt: next.prompt, answer: next.answer })
  }
  if (new Set(out.map((c) => JSON.stringify([c.mode, c.prompt]))).size < out.length) return refuse('Two of the new cards ask the same thing. Make each one ask something else.')
  const change = Reformulation.safeParse({ kind: 'split', cards: out })
  return change.success ? { ok: true, change: change.data } : refuse('Splitting needs two to four cards.')
}

export function buildExample(track: LeechView['track'], fields: { standard: string; spoken: string; gloss: string }): Built {
  if (!fields.standard.trim()) return refuse('Write the sentence first.')
  const example = Example.safeParse({ standard: fields.standard, spoken: track === 'fi' ? fields.spoken.trim() || null : null, regional: null, gloss: fields.gloss.trim() || null })
  return example.success ? { ok: true, change: { kind: 'example', example: example.data } } : refuse('Each line can be at most 600 characters.')
}
