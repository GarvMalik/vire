/** Turns the edit form into a card, or says which field is wrong and why. */
import { CardAnswer, CardPrompt } from '~/lib/shared/card'
import { normalize } from '~/lib/nlp/normalize'
import { ASK_BY_MEANING } from '~/lib/shared/follow'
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
  const changed = normalize(display) !== normalize(answer.display)
  // The list as it was belongs to the old answer. One the user has written in is taken as it stands.
  if (changed && accept.join('\n') === answer.accept.join('\n')) accept = []
  if ((mode === 'typed' || display !== answer.display) && !accept.includes(display)) accept = [display, ...accept]
  if (accept.length > ACCEPTED_LINES) return refuse(`Accepted typed answers: at most ${ACCEPTED_LINES} lines, counting the answer itself.`)

  const note = read('note')
  // The pair under the rule has no field of its own. One that shows the old answer goes with it.
  const old = normalize(answer.display)
  const pair = answer.note?.contrast ?? null
  const stale = changed && pair !== null && [pair.a, pair.b].some((side) => normalize(side).includes(old))
  // In a choice card the answer is one of the choices, so a new wording replaces the old one there too.
  const options = prompt.options?.map((o) => (o === answer.display ? display : o))
  if (options && (!options.includes(display) || new Set(options).size < options.length))
    return refuse('Answer must stay one of the choices, and differ from the others.')
  // Another answer is another thing, which the picture does not show (REQ-029). Its English stands in, and the first
  // letters of the old word go. What the user has written in those fields stays.
  const { picture, ...rest } = prompt
  const asks = picture !== undefined && changed
  const instruction = read('instruction')
  const cue = read('cue') || null
  const nextPrompt = CardPrompt.safeParse({
    ...rest,
    ...(options ? { options } : {}),
    ...(picture && !changed ? { picture } : {}),
    instruction: asks && instruction === prompt.instruction ? ASK_BY_MEANING : instruction,
    text: read('text'),
    cue: asks && cue === prompt.cue ? null : cue,
    gloss: read('gloss') || (asks ? picture.alt : null),
  })
  const nextAnswer = CardAnswer.safeParse({
    ...answer,
    // The base word, its grammar and the forms to refuse describe the old answer, and would let it count as right.
    ...(changed ? { lemma: null, features: null } : {}),
    // A form the user now accepts is no longer refused: a refused one would win.
    reject: changed ? [] : answer.reject.filter((entry) => !accept.some((form) => normalize(form) === normalize(entry.text))),
    display,
    accept,
    form: read('form') || null,
    note: note ? { contrast: stale ? null : pair, text: note } : null,
  })
  if (!nextPrompt.success || !nextAnswer.success) return refuse('The card could not be read from the form, so it was not saved.')
  return { ok: true, prompt: nextPrompt.data, answer: nextAnswer.data }
}
