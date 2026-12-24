import * as fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { lightCards, getCard, toCard } from '~/db/repo.server'
import { createScheduler, pick, type Scheduler, type SchedulerCard } from '~/lib/srs/scheduler'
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
