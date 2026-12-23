/** Turns the edit form into a card, or says which field is wrong and why. */
import { CardAnswer, CardPrompt } from '~/lib/shared/card'
import type { StudyCard } from '~/lib/shared/study'

export type EditField = 'instruction' | 'text' | 'cue' | 'gloss' | 'display' | 'accept' | 'form' | 'note'

/** The limits of the card schema, under the names the form shows. A test holds the two together. */
export const LIMITS = {
  instruction: ['Instruction', 600],
  text: ['Prompt', 600],
  cue: ['Cue', 600],
  gloss: ['Gloss', 600],
  display: ['Answer', 600],
  form: ['Form', 600],
  note: ['Rule note', 900],
} as const

const REQUIRED = ['instruction', 'text', 'display'] as const
const ACCEPTED_LINES = 20

type Edit = { ok: true; prompt: CardPrompt; answer: CardAnswer } | { ok: false; message: string }

export function readEdit({ mode, prompt, answer }: Pick<StudyCard, 'mode' | 'prompt' | 'answer'>, field: (name: EditField) => string): Edit {
  const read = (name: EditField) => field(name).trim()
  const refuse = (message: string): Edit => ({ ok: false, message })
  const count = (n: number) => n.toLocaleString('en-GB')

  for (const name of REQUIRED) if (!read(name)) return refuse(`${LIMITS[name][0]} cannot be empty.`)
  for (const [name, [label, limit]] of Object.entries(LIMITS)) {
    const { length } = read(name as keyof typeof LIMITS)
    if (length > limit) return refuse(`${label} is too long: ${count(length)} characters, and the limit is ${limit}.`)
  }

  let accept = read('accept').split('\n').map((s) => s.trim()).filter(Boolean)
  if (accept.some((s) => s.length > 600)) return refuse('Accepted typed answers: each line can be at most 600 characters.')
  if (mode === 'typed') {
    if (!read('text').includes('___')) return refuse('Prompt needs a gap for a typed card: three underscores, ___.')
    if (accept.length === 0) return refuse('Accepted typed answers cannot be empty for a typed card: no answer could match.')
  }
  // What is shown as the answer is always accepted when typed. A new one goes first, as the model answer.
  const display = read('display')
  if ((mode === 'typed' || display !== answer.display) && !accept.includes(display)) accept = [display, ...accept]
  if (accept.length > ACCEPTED_LINES) return refuse(`Accepted typed answers: at most ${ACCEPTED_LINES} lines, counting the answer itself.`)

  const note = read('note')
  const nextPrompt = CardPrompt.safeParse({ ...prompt, instruction: read('instruction'), text: read('text'), cue: read('cue') || null, gloss: read('gloss') || null })
  const nextAnswer = CardAnswer.safeParse({
    ...answer,
    display,
    accept,
    form: read('form') || null,
    note: note ? { contrast: answer.note?.contrast ?? null, text: note } : null,
  })
  if (!nextPrompt.success || !nextAnswer.success) return refuse('The card could not be read from the form, so it was not saved.')
  return { ok: true, prompt: nextPrompt.data, answer: nextAnswer.data }
}
