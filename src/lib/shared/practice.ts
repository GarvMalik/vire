/**
 * Exercises inside a chapter (REQ-035). They write nothing: no review, no log, no date. An exercise is
 * stored in the chapter's text, beside the section whose rule it tests.
 */
import { z } from 'zod'
import { CardAnswer, CardPrompt } from './card'
import type { AnswerCheck } from './study'

const line = z.string().trim().min(1).max(600)

export const ExerciseSlug = z.string().max(60).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
const shared = {
  /** One of a kind in its chapter, also beside the slugs of its items. */
  slug: ExerciseSlug,
  /** Someone who speaks the language has read it. Absent otherwise. */
  readBy: z.literal('person').optional(),
}

/** A gap to fill. `try` stands after its section, and `more` is kept for a mistake with the same rule. */
export const GapExercise = z.object({ kind: z.enum(['try', 'more']), ...shared, prompt: CardPrompt, answer: CardAnswer })
export type GapExercise = z.infer<typeof GapExercise>

/** One piece of a sentence to build. With `form`, only the base word is shown and the learner types `text`. */
export const Piece = z.object({
  text: line,
  form: z
    .object({
      base: line,
      accept: CardAnswer.shape.accept.min(1),
      reject: CardAnswer.shape.reject,
      lemma: line,
      features: z.record(z.string(), z.string()),
    })
    .optional(),
})
export type Piece = z.infer<typeof Piece>

export const MAX_PIECES = 9
export const BuildExercise = z.object({
  kind: z.literal('build'),
  ...shared,
  /** What the sentence means. This is the question. */
  gloss: line,
  /** In the order of the model sentence, without its first capital and its last mark. */
  pieces: z.array(Piece).min(3).max(MAX_PIECES),
  end: z.enum(['.', '?', '!']),
  /** Every order that is known to be right, as places in `pieces`. The first is the model. */
  orders: z.array(z.array(z.int().min(0).max(MAX_PIECES - 1))).min(1).max(16),
  /** Orders that are Finnish but say something else, each with what they say. Absent when there are none. */
  otherwise: z.array(z.object({ order: z.array(z.int().min(0).max(MAX_PIECES - 1)), reason: line })).min(1).max(6).optional(),
  rule: CardAnswer.shape.note.unwrap(),
})
export type BuildExercise = z.infer<typeof BuildExercise>

export const Exercise = z.discriminatedUnion('kind', [GapExercise, BuildExercise])
export type Exercise = z.infer<typeof Exercise>

/** A sentence to practise with: an exercise of the chapter, or a card that is not due soon (R7.3.4). */
export type Practice = { exercise: Exercise; cardId: string | null }

/** The pieces in the order the learner gave them, with what was typed for the base words. */
export const BuiltSentence = z.array(z.object({ piece: z.int().min(0).max(MAX_PIECES - 1), form: z.string().max(100).nullable() })).min(1).max(MAX_PIECES)
export type BuiltSentence = z.infer<typeof BuiltSentence>

export const ExerciseInput = z.object({
  chapterId: z.uuid(),
  slug: ExerciseSlug,
  given: z.union([z.object({ text: z.string().max(600) }), z.object({ pieces: BuiltSentence })]),
})
export type ExerciseInput = z.input<typeof ExerciseInput>

export type BuildCheck = {
  right: boolean
  /** False: the order is not on the list. Finnish order is free, so that does not make it wrong. */
  knownOrder: boolean
  /** What this order says instead, when that is known. */
  otherwise: string | null
  forms: { piece: number; check: AnswerCheck }[]
}
export type ExerciseCheck = { kind: 'gap'; check: AnswerCheck } | { kind: 'build'; check: BuildCheck }
