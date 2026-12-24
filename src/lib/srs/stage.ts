/** Stage, misses and leeches, as in the Definitions table and REQ-008. */
import type { Mode } from '../shared/card'
import type { Grade, Stage } from '../shared/scheduling'

export const SETTLED_S90_DAYS = 3
export const SETTLED_SUCCESS_DAYS = 2
export const LEECH_MISSES = 5
export const LEECH_MISSES_AFTER_REFORMULATION = 3
export const LEECH_S90_DAYS = 21

/** A review as far as stages care. */
export type GradedReview = { rating: Grade; slip: boolean; studyDay: string }

/** A grade of Hard, Good or Easy, except a Hard that replaced Again because it was a slip. */
export const isSuccess = (r: { rating: Grade; slip: boolean }): boolean => r.rating > 1 && !r.slip

/** `reviews` are the card's reviews that are not rolled back, oldest first. */
export function summarise(reviews: readonly GradedReview[]): { successDays: number; firstRating: Grade | null } {
  return {
    successDays: new Set(reviews.filter(isSuccess).map((r) => r.studyDay)).size,
    firstRating: reviews[0]?.rating ?? null,
  }
}

export function stageOf(card: { state: number; s90: number; successDays: number; firstRating: number | null }): Stage {
  if (card.state === 0) return 'new'
  if (card.s90 < SETTLED_S90_DAYS) return 'acquisition'
  // REQ-6201: require successes on at least two distinct study days before leaving acquisition.
  return card.successDays >= SETTLED_SUCCESS_DAYS ? 'settled' : 'acquisition'
}

/** A lapse, or a slip on a card in the review state. */
export const isMiss = (stateBefore: number, rating: Grade, slip: boolean): boolean =>
  stateBefore === 2 && (rating === 1 || slip)

export const isLeech = (card: { misses: number; reformulatedAt: number | null; s90: number }): boolean =>
  card.misses >= (card.reformulatedAt === null ? LEECH_MISSES : LEECH_MISSES_AFTER_REFORMULATION) && card.s90 < LEECH_S90_DAYS

/** A card the user answers by typing: not a flip card, and not one with choices. Only there can Again have been a slip. */
export const takesTypedAnswer = (card: { mode: Mode; options?: readonly string[] | undefined }): boolean =>
  // A rewrite is compared and graded by the user, so there is no checked answer to have slipped on.
  card.mode !== 'flip' && card.mode !== 'upgrade' && card.options === undefined
