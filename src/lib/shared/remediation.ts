/** What happens after a miss: comparison, remediation and leeches (REQ-007, REQ-008). */
import { z } from 'zod'
import { CardAnswer, CardPrompt, Example, type Track } from './card'
import { NoteCard } from './content'
import type { Practice } from './practice'
import type { SessionView } from './study'

/** What went wrong, where the comparison can tell. `other`: it differs, but no rule explains it. */
export const ErrorKind = z.enum(['gradation', 'case', 'ending', 'harmony', 'length', 'letters', 'collocation', 'register', 'other'])
export type ErrorKind = z.infer<typeof ErrorKind>

/** A run of characters. `changed` runs are underlined on both lines. */
export type Piece = { text: string; changed: boolean }
export type Comparison = {
  typed: Piece[]
  /** The accepted form closest to what was typed, which need not be the first in the list. */
  expected: Piece[]
  kind: ErrorKind
  /** Short, in data type, such as "kk→k" or "inessive, not elative". Null when nothing useful can be said. */
  label: string | null
}

const id = z.uuid()

/** A slip on a typed answer replaces Again by Hard, in one transaction. On other cards the cause is only recorded. */
export const CauseInput = z.object({
  sessionId: id,
  /** The attempt that was graded Again. */
  attemptId: id,
  cause: z.enum(['slip', 'gap']),
  /** Names the Hard that replaces it, made by the client so that sending twice counts once. */
  replacementId: id,
})
export type CauseInput = z.infer<typeof CauseInput>

/** Ends the step. Exactly one of the two: a corrected answer, or a skip. */
export const RetryInput = z.object({
  /** The attempt the remediation belongs to: the Hard, if a slip replaced the Again. */
  attemptId: id,
  retryText: z.string().trim().min(1).max(600).nullable(),
})
export type RetryInput = z.infer<typeof RetryInput>
/** `ok` is null when the answer cannot be checked, as with cards the user grades by comparing. */
export type RetryResult = { ok: boolean | null; reason: string | null }

/** The section that explains the rule of a missed card. `drill` is empty unless several of its cards were missed. */
export type RuleHelp = { chapterId: string; section: number; heading: string; next: Practice | null; drill: Practice[] }
/** `help`: only after a gap in the rule, and only where the course says which section explains the card. */
export type CauseResult = { attemptId: string; session: SessionView; help: RuleHelp | null }

export type LeechView = {
  cardId: string
  noteId: string
  version: number
  lemma: string
  track: Track
  collection: string | null
  /** Optional primary collection ID for weak-card drill navigation (R8.4.2). */
  collectionId?: string | null
  /** Optional contrasting confusion set containing this card or collection (R8.4.2). */
  contrastSetId?: string | null
  contrastTitle?: string | null
  /** Current note-level nuance/cue text for inline editing via follow.ts (R8.4.2). */
  nuance?: string | null
  misses: number
  /** Days until predicted recall falls to 90%. */
  s90: number
  card: NoteCard
  /** The newest wrong answers, newest first, at most 5. */
  wrongAnswers: string[]
}

/** A card the user has put away, by hand or by splitting it. */
export type SuspendedCard = { cardId: string; noteId: string; lemma: string; track: Track; prompt: CardPrompt; suspendedAt: number }
/** Newest first, at most 50. `total` counts them all. */
export type SuspendedList = { cards: SuspendedCard[]; total: number }

export const Reformulation = z.discriminatedUnion('kind', [
  /** The old card is suspended and the simpler ones join its note. */
  z.object({ kind: z.literal('split'), cards: z.array(NoteCard).min(2).max(4) }),
  /** The card with a contrasting cue added. Its schedule is kept. */
  z.object({ kind: z.literal('cue'), prompt: CardPrompt, answer: CardAnswer }),
  /** Shown after reveal, first among the examples. */
  z.object({ kind: z.literal('example'), example: Example }),
  z.object({ kind: z.literal('suspend') }),
])
export type Reformulation = z.infer<typeof Reformulation>
export const ReformulateInput = z.object({ cardId: id, version: z.number().int().min(0), change: Reformulation })
export type ReformulateInput = z.infer<typeof ReformulateInput>

export const SuggestInput = z.object({ cardId: id, kind: z.enum(['split', 'cue', 'example']) })
export const SuspendInput = z.object({ cardId: id, suspended: z.boolean() })
