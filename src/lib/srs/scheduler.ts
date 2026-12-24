/** The one place that talks to ts-fsrs. Pure: the time is always passed in (architecture.md section 4). */
import { DefaultScheduler } from 'ts-fsrs'
import { FSRS7_DEFAULT_WEIGHTS, FSRS7_MODEL_BOUNDS, FSRS7Algorithm } from 'ts-fsrs/models/fsrs-7'
import { DAY_MS } from '../shared/day'
import { GRADES, type Grade, type SchedulerState } from '../shared/scheduling'
import { availableAt } from './due'

export type SchedulerOptions = {
  desiredRetention: number
  maximumIntervalDays: number
  /** Personal weights, or null for the defaults that ship with ts-fsrs. */
  weights: readonly number[] | null
}

/** A card as the scheduler sees it. The id seeds the fuzz, so it must be the stored card id. */
export type SchedulerCard = SchedulerState & { cardId: string }

/** What one review leaves behind: the state before it, the grade and the time. */
export type ReviewRecord = {
  cardId: string
  rating: Grade
  reviewedAt: number
  before: SchedulerState
}

export type Scheduler = {
  newState(now: number): SchedulerState
  preview(card: SchedulerCard, now: number): Record<Grade, SchedulerState>
  review(card: SchedulerCard, grade: Grade, now: number): { state: SchedulerState; record: ReviewRecord }
  /** The exact state before `record`, given the card as that review left it. */
  rollback(card: SchedulerCard, record: ReviewRecord): SchedulerState
  /** Days until predicted recall falls to 90%. 0 for a new card. Never use raw `stability` for this. */
  s90(state: SchedulerState): number
  /** Exact threshold check equivalent to `s90(state) >= days`, evaluated in O(1) via the forgetting curve. */
  s90AtLeast(state: Pick<SchedulerState, 'state' | 'stability' | 'stabilityFast' | 'difficulty'>, days: number): boolean
  /** Predicted recall at `now`, 0 to 1. 0 for a new card. */
  retrievability(state: Pick<SchedulerState, 'state' | 'stability' | 'stabilityFast' | 'difficulty' | 'lastReviewAt'>, now: number): number
  /** Rebuilds a card from its reviews. The caller leaves out rolled-back rows and sorts by time. */
  replay(cardId: string, initial: SchedulerState, reviews: readonly { rating: Grade; reviewedAt: number }[]): SchedulerState
}

type FsrsState = 0 | 1 | 2 | 3
type FsrsCard = {
  cardId: string
  state: FsrsState
  scheduleStatus: string
  stability: number
  stabilityFast: number
  difficulty: number
  dueAt: Date
  lastReviewAt: Date | null
  reps: number
  lapses: number
  scheduledDays: number
  learningStep: number
}

/** The only mapper between stored state (milliseconds) and ts-fsrs cards (Date objects). */
function toFsrs(card: SchedulerCard) {
  return {
    cardId: card.cardId,
    state: card.state,
    scheduleStatus: card.scheduleStatus,
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    dueAt: new Date(card.dueAt),
    lastReviewAt: card.lastReviewAt === null ? null : new Date(card.lastReviewAt),
    reps: card.reps,
    lapses: card.lapses,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
  }
}

function fromFsrs(card: FsrsCard): SchedulerState {
  return {
    state: card.state,
    scheduleStatus: card.scheduleStatus,
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    dueAt: card.dueAt.getTime(),
    lastReviewAt: card.lastReviewAt === null ? null : card.lastReviewAt.getTime(),
    reps: card.reps,
    lapses: card.lapses,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
  }
}

/** Cold-start graduation caps when default FSRS-7 weights are active (REQ-6201). */
export const COLD_START_GOOD_GRADUATION_DAYS = 1
export const COLD_START_EASY_GRADUATION_DAYS = 4

/** With the default weights, how many times longer than the days waited the next gap may be (REQ-001). */
const GROWTH_LIMIT: Record<Grade, number> = { 1: Infinity, 2: 2.5, 3: 5, 4: 7 }
export const longestGap = (grade: Grade, waitedDays: number): number => Math.round(Math.max(1, waitedDays) * GROWTH_LIMIT[grade])

/** Whole days a review card was waited for. On the study day it is due, that is the gap it was given. */
function waitedDays(card: SchedulerState, now: number): number {
  const passed = Math.floor((now - (card.lastReviewAt ?? now)) / DAY_MS)
  return now >= availableAt(card) ? Math.max(card.scheduledDays, passed) : passed
}

export async function createScheduler(options: SchedulerOptions): Promise<Scheduler> {
  const fsrs = await DefaultScheduler({
    version: 'FSRS-7',
    desiredRetention: options.desiredRetention,
    ...(options.weights ? { weights: options.weights } : {}),
    enableShortTerm: true,
    learningSteps: ['1m', '10m'],
    relearningSteps: ['10m'],
    graduatingInterval: 1,
    allowModelOverride: false, // D3, REQ-6201
    enableFuzz: true, // seeded with cardId + reps
    maximumInterval: options.maximumIntervalDays, // D4
  })
  const defaultWeights = options.weights === null
  type Input = Parameters<typeof fsrs.review>[0]['card']
  const input = (card: SchedulerCard) => toFsrs(card) as Input
  // A clock set back must not make a review happen before the one before it.
  const at = (card: SchedulerState, now: number) => new Date(Math.max(now, card.lastReviewAt ?? now))
  const memory = (s: SchedulerState) => ({ stability: s.stability, stabilityFast: s.stabilityFast, difficulty: s.difficulty })

  const review: Scheduler['review'] = (card, grade, now) => {
    const time = at(card, now)
    const result = fsrs.review({ card: input(card), grade, now: time })
    const { cardId, ...before } = card
    let state = fromFsrs(result.card as FsrsCard)
    // FSRS-7's default weights jump to ~10d on Good graduation, ~53d on first-sight Easy and 23d on the next Good.
    // While no personal weights are active, the first gap (REQ-6201) and the growth after it (REQ-001) are limited.
    // Only the date moves. A card relearned after Again has short gaps of its own.
    if (defaultWeights && state.state === 2 && card.state !== 3) {
      const cap =
        card.state === 2
          ? Math.max(card.scheduledDays, longestGap(grade, waitedDays(card, time.getTime())))
          : grade === 4
            ? COLD_START_EASY_GRADUATION_DAYS
            : COLD_START_GOOD_GRADUATION_DAYS
      if (state.scheduledDays > cap) {
        state = { ...state, scheduledDays: cap, dueAt: time.getTime() + Math.round(cap * DAY_MS) }
      }
    }
    return {
      state,
      record: { cardId, rating: grade, reviewedAt: time.getTime(), before: pick(before) },
    }
  }

  return {
    newState: (now) => fromFsrs(fsrs.newCard({ now: new Date(now), cardId: 'new' }) as FsrsCard),
    preview(card, now) {
      const out: Partial<Record<Grade, SchedulerState>> = {}
      for (const grade of GRADES) out[grade] = review(card, grade, now).state
      return out as Record<Grade, SchedulerState>
    },
    review,
    rollback(card, record) {
      const b = record.before
      const revlog = {
        cardId: record.cardId,
        rating: record.rating,
        reviewTime: new Date(record.reviewedAt),
        state: b.state,
        scheduleStatus: b.scheduleStatus,
        stability: b.stability,
        stabilityFast: b.stabilityFast,
        difficulty: b.difficulty,
        dueAt: new Date(b.dueAt),
        lastReviewAt: b.lastReviewAt === null ? null : new Date(b.lastReviewAt),
        scheduledDays: b.scheduledDays,
        learningStep: b.learningStep,
      }
      type Revlog = Parameters<typeof fsrs.rollback>[0]['revlog']
      type Current = Parameters<typeof fsrs.rollback>[0]['card']
      return fromFsrs(fsrs.rollback({ card: toFsrs(card) as Current, revlog: revlog as Revlog }) as FsrsCard)
    },
    s90: (state) => (state.state === 0 ? 0 : fsrs.model.nextInterval(memory(state), 0.9)),
    s90AtLeast: (state, days) => state.state !== 0 && fsrs.model.forgettingCurve({ stability: state.stability, stabilityFast: state.stabilityFast, difficulty: state.difficulty }, days) >= 0.9,
    retrievability(state, now) {
      if (state.state === 0 || state.lastReviewAt === null) return 0
      return fsrs.model.forgettingCurve({ stability: state.stability, stabilityFast: state.stabilityFast, difficulty: state.difficulty }, Math.max(0, now - state.lastReviewAt) / DAY_MS)
    },
    replay(cardId, initial, reviews) {
      let state = initial
      for (const r of reviews) state = review({ ...state, cardId }, r.rating, r.reviewedAt).state
      return state
    },
  }
}

/** Copies the scheduler fields only, so that extra columns on a row never travel along. */
export function pick(s: SchedulerState): SchedulerState {
  return {
    state: s.state,
    scheduleStatus: s.scheduleStatus,
    stability: s.stability,
    stabilityFast: s.stabilityFast,
    difficulty: s.difficulty,
    dueAt: s.dueAt,
    lastReviewAt: s.lastReviewAt,
    reps: s.reps,
    lapses: s.lapses,
    scheduledDays: s.scheduledDays,
    learningStep: s.learningStep,
  }
}

/** The weights that ship with ts-fsrs. */
export const DEFAULT_WEIGHTS: readonly number[] = FSRS7_DEFAULT_WEIGHTS
export const WEIGHT_COUNT = FSRS7_DEFAULT_WEIGHTS.length

export type Memory = { stability: number; stabilityFast: number; difficulty: number }

/**
 * The FSRS-7 memory model alone, without steps, fuzz or dates. The load simulation runs it hundreds
 * of thousands of times, which the scheduler above is too slow for. Times are days.
 */
export function memoryModel(weights: readonly number[] | null) {
  const model = new FSRS7Algorithm(weights ?? FSRS7_DEFAULT_WEIGHTS, FSRS7_MODEL_BOUNDS)
  return {
    next: (memory: Memory | null, elapsedDays: number, rating: Grade): Memory => model.next_state(memory, elapsedDays, rating),
    interval: (memory: Memory, desiredRetention: number): number => model.next_interval(memory, desiredRetention),
    recall: (memory: Memory, elapsedDays: number): number => model.curve(elapsedDays, memory).retrievability,
  }
}
