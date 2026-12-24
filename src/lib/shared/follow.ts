/**
 * What an edit of an item does to its cards (REQ-012). A card stores its text itself, so without this it
 * would go on teaching the old one. Only text that the card has from the item changes: a sentence with
 * wording of its own could be wrong with another word in it.
 */
import type { CardAnswer, CardPrompt, Example, Track } from './card'

export type ItemText = { track: Track; lemma: string; gloss: string | null; spoken: string | null; nuance: string | null; examples: readonly Example[] }
type Card = { prompt: CardPrompt; answer: CardAnswer }

/** The word or one example, in its three wordings. A card can ask for one of them by another. */
type Unit = { standard: string | null; spoken: string | null; gloss: string | null }
const PAIRS = [
  ['standard', 'gloss'],
  ['gloss', 'standard'],
  ['standard', 'spoken'],
  ['spoken', 'standard'],
  ['spoken', 'gloss'],
  ['gloss', 'spoken'],
] as const

const NOTE_LIMIT = 900
/** What a card that asked with a picture says once the picture no longer fits (REQ-029). */
export const ASK_BY_MEANING = 'Type the word for this'

const sameExample = (a: Example, b: Example): boolean =>
  a.standard === b.standard && a.spoken === b.spoken && a.regional === b.regional && a.gloss === b.gloss && Boolean(a.reworded) === Boolean(b.reworded)

/** Which wordings the card's two sides are. A word can be written like its meaning; then the languages decide. */
function sides({ prompt, answer }: Card, unit: Unit, track: Track) {
  // Choices are made for one another, so such a card has wording of its own.
  if (prompt.options) return undefined
  const found = PAIRS.filter(([asked, told]) => prompt.text === unit[asked] && answer.display === unit[told])
  const fits = (lang: Track, side: keyof Unit) => lang === (side === 'gloss' ? 'en' : track)
  return found.find(([asked, told]) => fits(prompt.lang, asked) && fits(answer.lang, told)) ?? found[0]
}

/** The card with the new wording on both sides, or as it was if it does not ask for this unit. */
function withUnit(card: Card, before: Unit, after: Unit, track: Track): Card {
  const pair = sides(card, before, track)
  if (!pair) return card
  const { prompt, answer } = card
  const [text, display] = [after[pair[0]], after[pair[1]]]
  // A card cannot be without a side, so it keeps the old one.
  if (text === null || display === null) return card
  const accept = [...new Set(answer.accept.map((a) => (a === answer.display ? display : a)))]
  return {
    prompt: { ...prompt, text, gloss: prompt.gloss !== null && prompt.gloss === before.gloss ? after.gloss : prompt.gloss },
    answer: {
      ...answer,
      display,
      accept,
      reject: display === answer.display ? answer.reject : answer.reject.filter((r) => r.text !== display),
    },
  }
}

const filled = ({ prompt, answer }: Card): string => prompt.text.replace(/_{3,}/, answer.display)

/** The card after its item changed from `before` to `after`, or null if it stays as it is. */
export function followEdit(card: Card, before: ItemText, after: ItemText): Card | null {
  const { track } = before
  const word = (item: ItemText): Unit => ({ standard: item.lemma, spoken: item.spoken, gloss: item.gloss })
  let next = withUnit(card, word(before), word(after), track)
  if (next !== card && before.lemma !== after.lemma) {
    // The grammar line and the base form were about the old word.
    const { lemma } = next.answer
    next = { ...next, answer: { ...next.answer, form: null, lemma: lemma === before.lemma ? after.lemma : lemma } }
  }

  // A picture shows the old word (REQ-029), so the card asks by the meaning, and for the new word if it asked for the old one.
  if (next.prompt.picture && before.lemma !== after.lemma) {
    const { picture, ...prompt } = next.prompt
    const gloss = after.gloss ?? picture.alt
    next =
      next.answer.display === before.lemma
        ? { prompt: { ...prompt, instruction: ASK_BY_MEANING, cue: null, gloss }, answer: { ...next.answer, display: after.lemma, accept: [after.lemma], reject: [], lemma: null, features: null, form: null } }
        : { ...next, prompt: { ...prompt, instruction: ASK_BY_MEANING, gloss: picture.alt } }
  }

  // An example in the same place is the same one with new text. If their number changed, only what is gone is known.
  const aligned = before.examples.length === after.examples.length
  before.examples.forEach((old, i) => {
    if (after.examples.some((e) => sameExample(e, old))) return
    const now = aligned ? after.examples[i] : undefined
    if (now) next = withUnit(next, old, now, track)
    // A card made from this very sentence, such as one with a gap, would no longer fit it.
    const own = filled(next) === old.standard || next.prompt.text === old.standard
    if (own && now?.standard !== old.standard) return
    const { prompt, answer } = next
    next = {
      prompt: { ...prompt, gloss: own && now && prompt.gloss === old.gloss ? now.gloss : prompt.gloss },
      answer: { ...answer, examples: answer.examples.flatMap((e) => (sameExample(e, old) ? (now ?? []) : e)) },
    }
  })

  const { note } = next.answer
  if (note && note.text === before.nuance && before.nuance !== after.nuance && (after.nuance?.length ?? 0) <= NOTE_LIMIT)
    next = {
      ...next,
      answer: { ...next.answer, note: after.nuance !== null ? { ...note, text: after.nuance } : note.contrast ? note : null },
    }
  return JSON.stringify(next) === JSON.stringify(card) ? null : next
}

/** Whether the card has `text` in it as whole words, in any of its lines. */
export function mentions({ prompt, answer }: Card, text: string): boolean {
  const lines = [prompt.text, prompt.cue, prompt.gloss, filled({ prompt, answer }), answer.display, ...answer.accept, ...answer.examples.flatMap((e) => [e.standard, e.spoken, e.gloss])]
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const whole = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu')
  return lines.some((line) => line !== null && whole.test(line))
}
