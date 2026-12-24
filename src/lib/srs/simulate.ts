/**
 * Reviews per day for the next 90 days (REQ-003). Pure and seeded: the same input gives the same
 * numbers. It uses the memory model without fuzz, with the scheduler's limit on how fast gaps grow,
 * and counts a day's learning steps on that day.
 */
import { DAY_MS, studyDayEnd, studyDayOf } from '../shared/day'
import type { Track } from '../shared/card'
import type { Grade } from '../shared/scheduling'
import { studyDayStart } from './due'
import { BACKLOG_DAYS, MIN_USUAL_LOAD } from './queue'
import { longestGap, memoryModel, type Memory } from './scheduler'

export const SIMULATED_DAYS = 90
const TEN_MINUTES = 10 / 1440
const AGAIN: Grade = 1
const GOOD: Grade = 3

export type SimulatedCard = Memory & {
  track: Track
  /** ts-fsrs state: 0 new. */
  state: number
  dueAt: number
  lastReviewAt: number | null
}

export type SimulationInput = {
  /** Cards that can be studied, and the new ones of started chapters in the order they would come. */
  cards: readonly SimulatedCard[]
  newPerDay: Record<Track, number>
  newIntroducedToday: Record<Track, number>
  usualDailyLoad: number
  desiredRetention: number
  maximumIntervalDays: number
  weights: readonly number[] | null
  now: number
  seed: number
}

/** A number in [0, 1) that depends only on its three arguments, so that two runs differ by retention alone. */
function random(seed: number, card: number, n: number): number {
  let x = (seed ^ Math.imul(card + 1, 0x9e3779b1) ^ Math.imul(n + 1, 0x85ebca6b)) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad)
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97)
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296
}

const clampDays = (interval: number, maximum: number) => Math.min(maximum, Math.max(1, Math.round(interval)))

/** Reviews on each of the next 90 study days, starting today. */
export function simulateLoad(input: SimulationInput): number[] {
  const model = memoryModel(input.weights)
  const days = new Array<number>(SIMULATED_DAYS).fill(0)
  // Day numbers count from the start of today. Clock changes move a boundary by an hour, which does not matter here.
  const today = studyDayStart(studyDayOf(input.now))
  const dayOf = (at: number) => Math.floor((at - today) / DAY_MS)
  const dueOn: number[][] = Array.from({ length: SIMULATED_DAYS }, () => [])
  const memory: (Memory | null)[] = []
  /** When each card was last reviewed, in days from the start of today. */
  const last: number[] = []
  const seen: number[] = []
  const waiting: Record<Track, number[]> = { fi: [], en: [] }

  const schedule = (card: number, day: number) => {
    if (day < SIMULATED_DAYS) (dueOn[Math.max(0, day)] as number[]).push(card)
  }

  let overdue = 0
  input.cards.forEach((card, i) => {
    seen[i] = 0
    if (card.state === 0) {
      memory[i] = null
      waiting[card.track].push(i)
      return
    }
    memory[i] = { stability: card.stability, stabilityFast: card.stabilityFast, difficulty: card.difficulty }
    last[i] = ((card.lastReviewAt ?? input.now) - today) / DAY_MS
    // As in the queue, a review card is due for the whole study day its due time falls in.
    if (card.dueAt < today) overdue++
    schedule(i, card.dueAt < studyDayEnd(studyDayOf(input.now)) ? 0 : dayOf(card.dueAt))
  })
  const heldBack = overdue > BACKLOG_DAYS * Math.max(input.usualDailyLoad, MIN_USUAL_LOAD)
  const taken: Record<Track, number> = { fi: 0, en: 0 }

  /** One graded review at `at` days. Returns the memory after it. */
  const grade = (i: number, at: number, rating: Grade, day: number) => {
    const before = memory[i] ?? null
    memory[i] = model.next(before, before === null ? 0 : Math.max(0, at - (last[i] as number)), rating)
    last[i] = at
    days[day] = (days[day] as number) + 1
  }
  const nextReview = (i: number, day: number, longest: number) =>
    schedule(i, day + clampDays(Math.min(longest, model.interval(memory[i] as Memory, input.desiredRetention)), input.maximumIntervalDays))

  /** Cards first learned today with the default weights, which come back tomorrow. */
  const stepping = new Set<number>()
  for (let day = 0; day < SIMULATED_DAYS; day++) {
    const at = day === 0 ? (input.now - today) / DAY_MS : day + 0.25
    for (const i of dueOn[day] as number[]) {
      const current = memory[i] as Memory
      const n = seen[i] as number
      seen[i] = n + 1
      const recalled = stepping.delete(i) || random(input.seed, i, n) < model.recall(current, Math.max(0, at - (last[i] as number)))
      // With personal weights, and after a card is forgotten, gaps grow as the model has them.
      const longest = recalled && input.weights === null ? longestGap(GOOD, Math.round(at - (last[i] as number))) : Infinity
      grade(i, at, recalled ? GOOD : AGAIN, day)
      // Forgotten: once more after the 10-minute relearning step.
      if (!recalled) grade(i, at + TEN_MINUTES, GOOD, day)
      nextReview(i, day, longest)
    }
    for (const track of ['fi', 'en'] as const) {
      const room = day === 0 ? (heldBack ? 0 : input.newPerDay[track] - input.newIntroducedToday[track]) : input.newPerDay[track]
      for (let n = 0; n < room && taken[track] < waiting[track].length; n++) {
        const i = waiting[track][taken[track]++] as number
        // Good at once and after 10 minutes, then a day with the default weights (REQ-6201).
        grade(i, at, GOOD, day)
        grade(i, at + TEN_MINUTES, GOOD, day)
        if (input.weights !== null) nextReview(i, day, Infinity)
        else {
          stepping.add(i)
          schedule(i, day + 1)
        }
      }
    }
  }
  return days
}

/**
 * Days from the first to the fourth review of a card that is always graded Good (REQ-003). Null without
 * personal weights, when the limit on growth sets those gaps and retention does not.
 */
export function typicalInterval(desiredRetention: number, maximumIntervalDays: number, weights: readonly number[] | null): number | null {
  if (weights === null) return null
  const model = memoryModel(weights)
  const gap = (memory: Memory) => Math.min(maximumIntervalDays, model.interval(memory, desiredRetention))
  const learned = model.next(model.next(null, 0, GOOD), TEN_MINUTES, GOOD)
  return Math.round(gap(learned) + gap(model.next(learned, gap(learned), GOOD)))
}
