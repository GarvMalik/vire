/** What `A` says on a card, and never anything that would give the answer away before reveal (REQ-011). Pure. */
import { splitForms, type Register, type Track } from '~/lib/shared/card'
import type { StudyCard } from '~/lib/shared/study'

type Sound = { text: string; lang: Track }
type Card = Pick<StudyCard, 'mode' | 'track' | 'prompt' | 'answer'>

/** A conversation is a question in itself: its turns can be heard and switched before the answer (REQ-034). */
export const isTalk = (card: Pick<Card, 'prompt'>) => card.prompt.turns !== undefined

export const hasSpoken = (card: Card) => card.answer.examples.some((e) => e.spoken !== null)

export function sayTarget({ mode, track, prompt, answer }: Card, revealed: boolean, register: Register): Sound | null {
  // Each line of a conversation has its own buttons.
  if (prompt.turns) return null
  // A listening card with its own spoken clip never leaks it before reveal, and replays it after reveal.
  if (prompt.audio) return revealed ? { text: prompt.audio, lang: track } : null
  // `*form*` marks are for the eye.
  const question = splitForms(prompt.text).map((part) => part.text).join('')
  const gaps = question.split('___')
  // A gap cannot be read aloud without saying, or hinting at, what goes in it.
  if (!revealed) return gaps.length > 1 ? null : { text: question, lang: prompt.lang }
  // Spoken audio is always made from the spoken spelling.
  const spoken = register === 'spoken' ? answer.examples.find((e) => e.spoken !== null)?.spoken : null
  if (spoken) return { text: spoken, lang: track }
  if (gaps.length === 2 && prompt.lang === track) return { text: gaps.join(answer.display), lang: track }
  if (gaps.length === 1 && mode === 'flip' && prompt.lang === track) return { text: question, lang: track }
  if (answer.lang === track) return { text: answer.display, lang: track }
  return { text: question, lang: prompt.lang }
}

/** The text on the card that a sound belongs to. */
export type Place = 'prompt' | 'answer' | 'heard' | 'spoken'

export type Sounds = {
  prompt: Sound | null
  answer: Sound | null
  /** The line "You heard", where the clip was not the answer itself. */
  heard: Sound | null
  /** Where `A` starts when nothing has focus. */
  first: Place | null
}

/** Each sound stands beside the text it says. The question keeps its own after reveal, so that nothing moves. */
export function soundPlaces(card: Card, revealed: boolean, register: Register): Sounds {
  // On a listening card the sound is the question, and `Listen` holds it.
  const prompt = card.mode === 'listen' ? null : sayTarget(card, false, 'standard')
  const said = revealed ? sayTarget(card, true, 'standard') : null
  const sounds: Sounds = { prompt, answer: null, heard: null, first: prompt && 'prompt' }
  if (!said) return sounds
  if (card.prompt.audio && card.prompt.audio !== card.answer.display) return { ...sounds, heard: said, first: 'heard' }
  // What is said once revealed is the question again, or the answer, alone or in its gap.
  const again = said.text === splitForms(card.prompt.text).map((part) => part.text).join('')
  if (again) sounds.prompt = said
  else sounds.answer = said
  sounds.first = again ? 'prompt' : 'answer'
  if (register === 'spoken' && !card.prompt.audio) {
    // A register card has its spoken sentence in the question or in the answer, and elsewhere it is in the example.
    if (card.mode === 'register' && card.answer.register) sounds.first = card.answer.register === 'spoken' ? 'answer' : sounds.prompt ? 'prompt' : sounds.first
    else if (hasSpoken(card)) sounds.first = 'spoken'
  }
  return sounds
}
