/**
 * What goes into fitting personal weights (REQ-013, architecture.md section 4). Pure: the fitting
 * itself runs in a worker thread (src/db/optimise-worker.server.ts).
 */
import { DAY_MS, studyDayOf } from '../shared/day'
import type { Fit } from '../shared/memory'
import { DEFAULT_TIMEZONE } from '../shared/scheduling'

const OFFERS = [300, 1000] as const
const STEP = 1000
export const MIN_USABLE = OFFERS[0]
export const DEFAULT_OPTIMISER_TIMEZONE = DEFAULT_TIMEZONE
const TEST_SHARE = 0.2
/** Longest history of one card that is used, so that one card cannot make the work quadratic. */
const MAX_HISTORY = 256

/** The first number of usable reviews above `usable` at which a fit is offered: 300, 1,000, 2,000, ... */
export function nextOffer(usable: number): number {
  return OFFERS.find((n) => n > usable) ?? (Math.floor(usable / STEP) + 1) * STEP
}

/** `fittedAt`: usable reviews when the newest saved weights were fitted, 0 if there are none. */
export const offer = (usable: number, fittedAt: number) => ({ offered: usable >= nextOffer(fittedAt), nextAt: nextOffer(usable) })

export type TrainingReview = {
  cardId: string
  rating: number
  reviewedAt: number
  studyDay: string
  state: number
  epochId?: number
}

export type TrainingOptions = {
  /** IANA timezone for study-day boundaries (REQ-6203). When omitted, uses the logged `studyDay`. */
  timeZone?: string
  /** Optional study epoch filter (Phase 6.3). */
  epochId?: number | null
}

export type TrainingSet = {
  /** One history for each card: grades, and days since the review before (0 for the first). */
  cards: { ratings: number[]; deltas: number[] }[]
  /** Items as [card, length, card, length, ...]: a review with all the earlier ones of its card. */
  train: number[]
  test: number[]
  /** Reviews that can be used, as REQ-013 counts them. */
  usable: number
}

/**
 * `reviews` are those not rolled back, grouped by card and in the order they were saved. `testShare`
 * of the reviews, the latest, are kept out of training. A slip arrives as Hard, as it was saved.
 */
export function trainingSet(reviews: readonly TrainingReview[], testShare = TEST_SHARE, options?: TrainingOptions): TrainingSet {
  const byCard = new Map<string, TrainingReview[]>()
  for (const r of reviews) {
    if (options?.epochId != null && r.epochId !== options.epochId) continue
    const list = byCard.get(r.cardId)
    if (list) list.push(r)
    else byCard.set(r.cardId, [r])
  }
  const dayOf = (r: TrainingReview) => (options?.timeZone ? studyDayOf(r.reviewedAt, options.timeZone) : r.studyDay)
  const cards: TrainingSet['cards'] = []
  const items: { card: number; length: number; at: number }[] = []
  let usable = 0
  for (const history of byCard.values()) {
    if (new Set(history.map(dayOf)).size < 2) continue
    usable += history.length
    // A history that does not start with a new card is incomplete, and would mislead the fit.
    if (history[0]?.state !== 0) continue
    const used = history.slice(0, MAX_HISTORY)
    const card = cards.length
    cards.push({
      ratings: used.map((r) => r.rating),
      deltas: used.map((r, i) => Math.max(0, r.reviewedAt - (used[i - 1]?.reviewedAt ?? r.reviewedAt)) / DAY_MS),
    })
    for (let i = 1; i < used.length; i++) items.push({ card, length: i + 1, at: (used[i] as TrainingReview).reviewedAt })
  }
  items.sort((a, b) => a.at - b.at || a.card - b.card || a.length - b.length)
  const split = items.length - Math.floor(items.length * testShare)
  const flat = (part: typeof items) => part.flatMap((i) => [i.card, i.length])
  return { cards, train: flat(items.slice(0, split)), test: flat(items.slice(split)), usable }
}

/** Better on both measures, with finite metrics only. */
export const isBetter = (fitted: Fit, current: Fit): boolean =>
  Number.isFinite(fitted.logLoss) &&
  Number.isFinite(fitted.rmse) &&
  Number.isFinite(current.logLoss) &&
  Number.isFinite(current.rmse) &&
  fitted.logLoss < current.logLoss &&
  fitted.rmse < current.rmse
