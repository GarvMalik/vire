import * as fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { lightCards, getCard, toCard } from '~/db/repo.server'
import { createScheduler, DEFAULT_WEIGHTS, pick, type Scheduler, type SchedulerCard } from '~/lib/srs/scheduler'
import { isLeech, isMiss, stageOf, summarise } from '~/lib/srs/stage'
import { DAY_MS } from '~/lib/shared/day'
import { DEFAULT_SETTINGS, type Grade } from '~/lib/shared/scheduling'
import { at, cleanUp, rows, seeded } from './helpers'

let scheduler: Scheduler
beforeAll(async () => void (scheduler = await createScheduler({ ...DEFAULT_SETTINGS, weights: null })))
afterAll(cleanUp)

const gradeArb = fc.constantFrom<Grade>(1, 2, 3, 4)
const history = fc.array(fc.record({ grade: gradeArb, gap: fc.integer({ min: 1, max: 90 * DAY_MS }) }), { maxLength: 12 })
const fresh = (id = 'card-1'): SchedulerCard => ({ cardId: id, ...scheduler.newState(at(1)) })

function run(steps: { grade: Grade; gap: number }[]) {
  let card = fresh()
  let now = at(1)
  const records = []
  for (const step of steps) {
    now += step.gap
    const { state, record } = scheduler.review(card, step.grade, now)
    records.push({ record, after: { ...state, cardId: card.cardId } })
    card = { ...state, cardId: card.cardId }
  }
  return { card, now, records }
}

describe('scheduler', () => {
  it('REQ-001 a card stored and loaded again previews and reviews the same', async () => {
    const db = await seeded()
    const [first] = await lightCards(db.orm)
    const id = first!.id
    await fc.assert(
      fc.asyncProperty(history, async (steps) => {
        let card: SchedulerCard = { cardId: id, ...scheduler.newState(at(1)) }
        let now = at(1)
        for (const step of steps) card = { ...scheduler.review(card, step.grade, (now += step.gap)).state, cardId: id }
        const state = pick(card)
        const set = Object.entries(state).map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)} = ${v === null ? 'NULL' : typeof v === 'string' ? `'${v}'` : v}`)
        await rows(db, `UPDATE cards SET ${set.join(', ')} WHERE id = '${id}'`)
        const loaded = toCard((await getCard(db.orm, id))!)
        expect(loaded).toEqual(card)
        expect(scheduler.preview(loaded, now + DAY_MS)).toEqual(scheduler.preview(card, now + DAY_MS))
      }),
      { numRuns: 40 },
    )
  })

  it('REQ-004 fuzz gives the same result for the same card and review count', async () => {
    const other = await createScheduler({ ...DEFAULT_SETTINGS, weights: null })
    const due = (s: Scheduler, id: string) => s.preview({ ...fresh(id), state: 2, scheduleStatus: 'review', stability: 40, stabilityFast: 400, difficulty: 5, reps: 3, lastReviewAt: at(1) }, at(41))[3].dueAt
    const ids = Array.from({ length: 10 }, (_, i) => `card-${i}`)
    for (const id of ids) expect(due(other, id)).toBe(due(scheduler, id))
    expect(new Set(ids.map((id) => due(scheduler, id))).size).toBeGreaterThan(1)
  })

  it('REQ-002 rollback returns the exact previous state', () => {
    void fc.assert(
      fc.property(history, (steps) => {
        for (const { record, after } of run(steps).records) expect(scheduler.rollback(after, record)).toEqual(record.before)
      }),
    )
  })

  it('REQ-001 replaying the history gives the same card, and no input is mutated', () => {
    void fc.assert(
      fc.property(history, (steps) => {
        const { card, records } = run(steps)
        const initial = scheduler.newState(at(1))
        const copy = { ...initial }
        const replayed = scheduler.replay('card-1', initial, records.map((r) => r.record))
        expect({ ...replayed, cardId: 'card-1' }).toEqual(records.length ? card : { ...initial, cardId: 'card-1' })
        expect(initial).toEqual(copy)
      }),
      { numRuns: 50 },
    )
  })

  it('REQ-001 no interval exceeds the maximum', () => {
    const steps = Array.from({ length: 12 }, () => ({ grade: 4 as const, gap: 400 * DAY_MS }))
    for (const { after } of run(steps).records) expect(after.scheduledDays).toBeLessThanOrEqual(365)
  })

  it('REQ-6201 cold-start Good and Easy are bounded (no 20d or 53d jumps); S90 is not raw stability', () => {
    const newCard = fresh()
    const first = scheduler.preview(newCard, at(1))
    expect(first[1].dueAt - at(1)).toBe(60_000)
    expect(first[2].dueAt - at(1)).toBeGreaterThan(60_000)
    expect(first[2].dueAt - at(1)).toBeLessThan(10 * 60_000)
    expect(first[3].dueAt - at(1)).toBe(10 * 60_000)
    // First-sight Easy must be bounded (<= 10d), never 53d.
    expect(first[4].state).toBe(2)
    expect(first[4].scheduledDays).toBeGreaterThanOrEqual(2)
    expect(first[4].scheduledDays).toBeLessThanOrEqual(10)
    expect(first[4].dueAt - at(1)).toBeLessThanOrEqual(10 * DAY_MS)

    let card = newCard
    let now = at(1)
    const intervals: number[] = []
    for (let i = 0; i < 3; i++) {
      card = { ...scheduler.review(card, 3, now).state, cardId: card.cardId }
      intervals.push(card.dueAt - now)
      now = card.dueAt
    }
    expect(intervals[0]).toBe(10 * 60_000)
    // Graduating Good must be bounded (<= 4d, 1d graduating step), never jumping to 10d-20d on first graduation.
    expect(intervals[1]).toBe(DAY_MS)
    expect(intervals[2]! / DAY_MS).toBeGreaterThan(2)
    expect(scheduler.s90(card)).not.toBeCloseTo(card.stability, 0)
    expect(scheduler.retrievability(card, card.lastReviewAt! + scheduler.s90(card) * DAY_MS)).toBeCloseTo(0.9, 3)
    expect(scheduler.s90(fresh())).toBe(0)
  })

  /** The gaps in days of a card graded each time it is due. */
  const gaps = (s: Scheduler, grades: Grade[], id = 'card-1') => {
    let card: SchedulerCard = { cardId: id, ...s.newState(at(1)) }
    let now = at(1)
    return grades.map((grade) => {
      card = { ...s.review(card, grade, now).state, cardId: id }
      const gap = (card.dueAt - now) / DAY_MS
      expect(gap).toBeCloseTo(card.scheduledDays, 6)
      now = card.dueAt
      return gap
    })
  }

  it('REQ-001 a later gap is at most 5 times the last after Good, 7 after Easy and 2.5 after Hard', () => {
    expect(gaps(scheduler, [3, 3, 3, 3, 3]).slice(1)).toEqual([1, 5, 25, 125])
    expect(gaps(scheduler, [4, 4, 4])).toEqual([4, 28, 196])
    expect(gaps(scheduler, [3, 3, 2, 2]).slice(1)).toEqual([1, 3, 8])
    // A forgotten card starts again at a day.
    expect(gaps(scheduler, [3, 3, 3, 1, 3, 3]).slice(4)[0]).toBe(1)
  })

  it('REQ-001 the limit holds for any history, keeps the order of the grades and never shortens a gap', async () => {
    await fc.assert(
      fc.property(history, (steps) => {
        const { card, now, records } = run(steps)
        for (const { record, after } of records) {
          if (record.before.state !== 2 || after.state !== 2) continue
          const waited = Math.max(1, record.before.scheduledDays, Math.floor((record.reviewedAt - record.before.lastReviewAt!) / DAY_MS))
          expect(after.scheduledDays).toBeLessThanOrEqual(Math.round(waited * 7))
        }
        const next = scheduler.preview(card, now + DAY_MS)
        if (card.state !== 2) return
        expect(next[2].dueAt).toBeLessThanOrEqual(next[3].dueAt)
        expect(next[3].dueAt).toBeLessThanOrEqual(next[4].dueAt)
      }),
    )
  })

  it('REQ-001 reviews before the due day do not get round the limit, and a late one counts what was waited', () => {
    let card = fresh()
    let now = at(1)
    for (let i = 0; i < 3; i++) {
      card = { ...scheduler.review(card, 3, now).state, cardId: card.cardId }
      now = card.dueAt
    }
    expect(card.scheduledDays).toBe(5)
    const last = card.lastReviewAt!
    let early = card
    for (let i = 1; i <= 3; i++) {
      early = { ...scheduler.review(early, 3, last + i * 60_000).state, cardId: card.cardId }
      expect(early.scheduledDays).toBe(5)
    }
    // Two days early: three days were waited.
    expect(scheduler.review(card, 3, last + 3 * DAY_MS).state.scheduledDays).toBe(15)
    // In the morning of the day it is due, it was waited for in full.
    expect(scheduler.review(card, 3, card.dueAt - 4 * 3_600_000).state.scheduledDays).toBe(25)
    expect(scheduler.review(card, 3, last + 10 * DAY_MS).state.scheduledDays).toBe(50)
  })

  it('REQ-001 the limit moves the date only, and personal weights have none', async () => {
    const own = await createScheduler({ ...DEFAULT_SETTINGS, weights: DEFAULT_WEIGHTS })
    let [a, b] = [fresh(), fresh()]
    for (const day of [0, 0.01, 1, 6, 30]) {
      const now = at(1) + day * DAY_MS
      a = { ...scheduler.review(a, 3, now).state, cardId: 'card-1' }
      b = { ...own.review(b, 3, now).state, cardId: 'card-1' }
      expect([a.stability, a.stabilityFast, a.difficulty]).toEqual([b.stability, b.stabilityFast, b.difficulty])
    }
    expect(gaps(own, [3, 3, 3]).at(-1)).toBeGreaterThan(20)
  })

  it('REQ-6202 fractional sub-day scheduledDays and FSRS-7 memory parameters persist without integer flooring', async () => {
    const db = await seeded()
    const [first] = await lightCards(db.orm)
    const id = first!.id
    const initial: SchedulerCard = { cardId: id, ...scheduler.newState(at(1)) }
    const { state } = scheduler.review(initial, 3, at(1))
    expect(state.scheduledDays).toBeCloseTo(10 / 1440, 6)
    expect(state.scheduledDays).toBeGreaterThan(0)
    expect(state.scheduledDays).toBeLessThan(1)
    const set = Object.entries(pick(state)).map(
      ([k, v]) => `${k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)} = ${v === null ? 'NULL' : typeof v === 'string' ? `'${v}'` : v}`,
    )
    await rows(db, `UPDATE cards SET ${set.join(', ')} WHERE id = '${id}'`)
    const loaded = toCard((await getCard(db.orm, id))!)
    expect(loaded.scheduledDays).toBeCloseTo(10 / 1440, 6)
    expect(loaded.stability).toBeCloseTo(state.stability, 6)
    expect(loaded.stabilityFast).toBeCloseTo(state.stabilityFast, 6)
    expect(loaded.difficulty).toBeCloseTo(state.difficulty, 6)
  })

  it('R8.1.3 s90AtLeast matches s90 >= days across arbitrary FSRS-7 histories', async () => {
    await fc.assert(
      fc.property(history, (steps) => {
        const { card } = run(steps)
        for (const threshold of [1, 3, 7, 21]) {
          expect(scheduler.s90AtLeast(card, threshold)).toBe(scheduler.s90(card) >= threshold)
        }
      }),
    )
  })
})

describe('stages and leeches', () => {
  const settled = { state: 2, s90: 5, successDays: 2, firstRating: 3 }

  it('REQ-005 REQ-6201 a card leaves acquisition at S90 3 only after successes on 2 study days', () => {
    expect(stageOf({ ...settled, state: 0 })).toBe('new')
    expect(stageOf(settled)).toBe('settled')
    expect(stageOf({ ...settled, s90: 2.9 })).toBe('acquisition')
    expect(stageOf({ ...settled, successDays: 1 })).toBe('acquisition')
    expect(stageOf({ ...settled, successDays: 1, firstRating: 4 })).toBe('acquisition')
  })

  it('REQ-007 a slip is not a successful recall', () => {
    const review = (rating: Grade, slip: boolean, studyDay: string) => ({ rating, slip, studyDay })
    expect(summarise([review(3, false, 'a'), review(3, false, 'a'), review(2, true, 'b'), review(1, false, 'c')])).toEqual({ successDays: 1, firstRating: 3 })
  })

  it('REQ-008 misses are lapses or slips in review, and the leech rule tightens after reformulating', () => {
    expect([isMiss(2, 1, false), isMiss(2, 2, true), isMiss(1, 1, false), isMiss(2, 2, false)]).toEqual([true, true, false, false])
    expect(isLeech({ misses: 5, reformulatedAt: null, s90: 20 })).toBe(true)
    expect(isLeech({ misses: 4, reformulatedAt: null, s90: 1 })).toBe(false)
    expect(isLeech({ misses: 5, reformulatedAt: null, s90: 21 })).toBe(false)
    expect(isLeech({ misses: 3, reformulatedAt: 1, s90: 1 })).toBe(true)
  })
})
