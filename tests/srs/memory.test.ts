import { randomUUID } from 'node:crypto'
import * as fc from 'fast-check'
import { sql } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { listBackups } from '~/db/backup.server'
import * as memory from '~/db/memory-service.server'
import type { Db } from '~/db/open.server'
import * as repo from '~/db/repo.server'
import { schedulerFor } from '~/db/service.server'
import * as study from '~/db/study-service.server'
import { isBetter, nextOffer, offer, trainingSet, type TrainingReview } from '~/lib/srs/optimise'
import { runFit } from '~/db/optimise-worker.server'
import { createScheduler, DEFAULT_WEIGHTS } from '~/lib/srs/scheduler'
import { simulateLoad, typicalInterval, type SimulatedCard, type SimulationInput } from '~/lib/srs/simulate'
import { calibration, forecast, S90_EDGES } from '~/lib/srs/stats'
import { DAY_MS, studyDayOf } from '~/lib/shared/day'
import { DEFAULT_SETTINGS, type Grade } from '~/lib/shared/scheduling'
import { at, cardRow, cleanUp, grade, MINUTE, openTest, rows, seeded, start, undo, unwrap } from './helpers'

// Whole histories are written and fitted here, which is slow beside other test files on a busy machine.
vi.setConfig({ testTimeout: 60_000 })

afterEach(cleanUp)

const card = (i: number, over: Partial<SimulatedCard> = {}): SimulatedCard => ({
  track: i % 3 === 0 ? 'en' : 'fi',
  state: 0,
  stability: 0,
  stabilityFast: 0,
  difficulty: 0,
  dueAt: at(1),
  lastReviewAt: null,
  ...over,
})
const simulation = (cards: SimulatedCard[], over: Partial<SimulationInput> = {}): SimulationInput => ({
  cards,
  newPerDay: { fi: 10, en: 5 },
  newIntroducedToday: { fi: 0, en: 0 },
  usualDailyLoad: 0,
  desiredRetention: 0.9,
  maximumIntervalDays: 365,
  weights: null,
  now: at(1),
  seed: 1,
  ...over,
})
const sum = (days: number[]) => days.reduce((a, b) => a + b, 0)

describe('load simulation', () => {
  const mixed = Array.from({ length: 10_000 }, (_, i) =>
    i % 2 === 0
      ? card(i)
      : card(i, { state: 2, stability: 1 + (i % 90), stabilityFast: 5 + (i % 300), difficulty: 1 + (i % 9), dueAt: at(1) + ((i % 60) - 10) * DAY_MS, lastReviewAt: at(1) - (1 + (i % 40)) * DAY_MS }),
  )

  it('REQ-003 simulates 90 days for 10,000 cards in under a second, the same each time', () => {
    const begin = performance.now()
    const days = simulateLoad(simulation(mixed))
    const took = performance.now() - begin
    console.log(`simulation of 10,000 cards: ${took.toFixed(0)} ms, ${sum(days)} reviews`)
    expect(took).toBeLessThan(1000)
    expect(days).toHaveLength(90)
    expect(simulateLoad(simulation(mixed))).toEqual(days)
  })

  it('REQ-003 gives more reviews for a higher retention', () => {
    const cards = mixed.slice(0, 2000)
    expect(sum(simulateLoad(simulation(cards, { desiredRetention: 0.95 })))).toBeGreaterThan(
      sum(simulateLoad(simulation(cards, { desiredRetention: 0.8 }))),
    )
  })

  it('REQ-003 takes new cards at the limits, from what there is', () => {
    const days = simulateLoad(simulation(Array.from({ length: 30 }, (_, i) => card(i, { track: 'fi' })), { newIntroducedToday: { fi: 4, en: 0 } }))
    expect(days[0]).toBe(12)
    // The next day: ten new cards twice, and the one-day step of the six.
    expect(days[1]).toBe(26)
    expect(sum(simulateLoad(simulation([])))).toBe(0)
  })

  it('REQ-003 says how long intervals become, as the scheduler has it', async () => {
    const scheduler = await createScheduler({ ...DEFAULT_SETTINGS, desiredRetention: 0.78, weights: DEFAULT_WEIGHTS })
    let state = scheduler.newState(at(1))
    for (let i = 0; i < 3; i++) state = scheduler.review({ ...state, cardId: 'x' }, 3, state.dueAt).state
    const real = (state.dueAt - at(1)) / DAY_MS
    const said = typicalInterval(0.78, 365, DEFAULT_WEIGHTS)!
    expect(Math.abs(said - real)).toBeLessThan(Math.max(2, real * 0.15))
    expect(said).toBeGreaterThan(typicalInterval(0.9, 365, DEFAULT_WEIGHTS)!)
    // Without personal weights the growth limit sets the gaps, so a number would be wrong.
    expect(typicalInterval(0.78, 365, null)).toBeNull()
  })

  it('REQ-003 has no one-day step with personal weights, as the scheduler', () => {
    const days = simulateLoad(simulation([card(1)], { weights: DEFAULT_WEIGHTS }))
    expect(days.slice(0, 9)).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 0])
  })

  it('REQ-001 REQ-003 brings a card back when the scheduler does', async () => {
    const scheduler = await createScheduler({ ...DEFAULT_SETTINGS, weights: null })
    // Never forgotten, as recall is about 1 at this age: started today, then after 1, 5 and 25 days.
    let state = scheduler.newState(at(1))
    const real: number[] = []
    for (let i = 0; i < 5; i++) {
      real.push(Math.floor((state.dueAt - at(1)) / DAY_MS))
      state = scheduler.review({ ...state, cardId: 'x' }, 3, state.dueAt).state
    }
    expect([...new Set(real)]).toEqual([0, 1, 6, 31])
    const always = Array.from({ length: 40 }, (_, seed) => simulateLoad(simulation([card(1)], { seed })))
    const same = always.filter((days) => days.every((n, day) => n === ({ 0: 2, 1: 1, 6: 1, 31: 1 } as Record<number, number>)[day] || (n === 0 && ![0, 1, 6, 31].includes(day))))
    expect(same.length).toBeGreaterThan(20)
    // Never after 23 days, as it was without the limit.
    expect(always.some((days) => days[24]! > 0 && days[6] === 0)).toBe(false)
  })
})

describe('statistics', () => {
  it('REQ-013 says how many reviews calibration still needs', () => {
    expect(calibration([{ predicted: 0.9, success: true }])).toEqual({ needed: 99, predicted: 0, actual: 0, bins: [] })
    const full = calibration(Array.from({ length: 100 }, (_, i) => ({ predicted: i < 50 ? 0.5 : 0.92, success: i % 4 !== 0 })))
    expect(full.needed).toBe(0)
    expect(full.actual).toBeCloseTo(0.75)
    expect(full.bins.map((b) => b.count)).toEqual([50, 50])
    expect(S90_EDGES).toEqual(expect.arrayContaining([3, 21, 90]))
  })

  it('counts what is overdue as today', () => {
    const days = forecast([at(1) - 5 * DAY_MS, at(1), at(3), at(1) + 40 * DAY_MS], at(1))
    expect(days).toHaveLength(30)
    expect(days.map((d) => d.count).slice(0, 3)).toEqual([2, 0, 1])
    expect(sum(days.map((d) => d.count))).toBe(3)
  })

  it('REQ-003 gives the Memory view and a simulation from real cards', async () => {
    const db = await seeded()
    let view = await start(db, at(1))
    view = await grade(db, view, 3, at(1))
    await grade(db, view, 1, at(1, 10, 1))
    const stats = unwrap(await memory.getMemoryStats(db, null, at(1, 11)))
    expect(stats.reviews).toBe(2)
    expect(stats.calibration.needed).toBe(100)
    expect(sum(stats.s90.map((b) => b.fi + b.en))).toBe(2)
    const load = unwrap(await memory.simulateLoad(db, { desiredRetention: 0.8 }, at(1, 11)))
    expect(load.days).toHaveLength(90)
    expect(load.average).toBeGreaterThan(0)
    expect(load.currentAverage).toBeGreaterThanOrEqual(load.average)
    expect((await memory.simulateLoad(db, { desiredRetention: 0.99 }, at(1))).ok).toBe(false)
  })
})

/** Writes a history straight into the database: `perCard` reviews of each card, a few days apart. */
async function history(db: Db, perCard: number, forgetEvery = 5): Promise<void> {
  const cards = await rows<{ id: string }>(db, 'SELECT id FROM cards ORDER BY id')
  const { scheduler, settings, weightsId } = await schedulerFor(db.orm)
  let n = 0
  await db.write(at(1), () =>
    db.orm.transaction(async (tx) => {
      for (const { id } of cards) {
        let now = at(1)
        for (let i = 0; i < perCard; i++) {
          const card = await repo.getCard(tx, id)
          if (!card) throw new Error('no card')
          const rating: Grade = ++n % forgetEvery === 0 ? 1 : 3
          await repo.saveReview(tx, scheduler, {
            card, grade: rating, slip: false, sessionId: null, attemptId: randomUUID(), studyDay: studyDayOf(now),
            durationMs: 3000, answerText: null, weightsId,
            settings: { desiredRetention: settings.desiredRetention, maximumIntervalDays: settings.maximumIntervalDays },
            now,
          })
          now += (1 + ((n * 7) % 9)) * DAY_MS
        }
      }
    }),
  )
}

const LATER = at(1) + 200 * DAY_MS
const count = async (db: Db, query: string) => (await rows<{ n: number }>(db, query))[0]?.n

async function accepted(db: Db, moveDueDates = false) {
  const report = unwrap(await memory.fitWeights(db, null, LATER))
  return unwrap(await memory.acceptFit(db, { fitId: report.fitId, moveDueDates }, LATER))
}

const memoryColumns = 'SELECT id, stability, stability_fast, difficulty, state, reps, lapses, success_days, first_rating, due_at, scheduled_days FROM cards ORDER BY id'

describe('personal weights', () => {
  it('REQ-013 offers a fit at 300 usable reviews, at 1,000 and at each further 1,000', () => {
    expect([0, 300, 999, 1000, 2000, 2500].map(nextOffer)).toEqual([300, 1000, 1000, 2000, 3000, 3000])
    expect(offer(299, 0)).toEqual({ offered: false, nextAt: 300 })
    expect(offer(300, 0)).toEqual({ offered: true, nextAt: 1000 })
    expect(offer(700, 500)).toEqual({ offered: false, nextAt: 1000 })
    expect(offer(1200, 500)).toEqual({ offered: true, nextAt: 2000 })
  })

  it('REQ-013 measures on the latest 20%, from cards of two study days or more', () => {
    const review = (cardId: string, i: number, day: number): TrainingReview => ({ cardId, rating: 3, reviewedAt: at(day, 10, i), studyDay: studyDayOf(at(day)), state: i === 0 ? 0 : 2 })
    const set = trainingSet([review('one-day', 0, 1), review('one-day', 1, 1), ...[1, 2, 3, 4, 5, 6].map((d, i) => review('a', i, d))])
    expect(set.usable).toBe(6)
    expect(set.train).toEqual([0, 2, 0, 3, 0, 4, 0, 5])
    expect(set.test).toEqual([0, 6])
    expect(set.cards[0]?.deltas[0]).toBe(0)
  })

  it('REQ-013 does not recommend a fit that is not better on both measures', () => {
    const current = { logLoss: 0.5, rmse: 0.1 }
    expect(isBetter({ logLoss: 0.4, rmse: 0.09 }, current)).toBe(true)
    expect(isBetter({ logLoss: 0.4, rmse: 0.11 }, current)).toBe(false)
    expect(isBetter({ logLoss: 0.6, rmse: 0.05 }, current)).toBe(false)
    expect(isBetter(current, current)).toBe(false)
  })

  it('REQ-013 reports both sets as measured by the optimiser, and saves nothing before it is accepted', async () => {
    const db = await seeded()
    expect((await memory.fitWeights(db, null, at(1))).ok).toBe(false)
    await history(db, 30)
    const view = unwrap(await memory.getOptimiser(db, null, LATER))
    expect(view.usable).toBeGreaterThanOrEqual(300)
    expect(view.offered).toBe(true)
    const report = unwrap(await memory.fitWeights(db, null, LATER))
    expect(report.recommended).toBe(isBetter(report.fitted, report.current))
    expect(report.trainedOn).toBeGreaterThan(report.measuredOn)
    for (const n of [report.current.logLoss, report.current.rmse, report.fitted.logLoss, report.fitted.rmse]) expect(n).toBeGreaterThan(0)
    expect(await count(db, 'SELECT count(*) AS n FROM weight_sets')).toBe(0)
  })

  it('REQ-013 replays every card after a backup, keeps due dates, and goes back to the defaults', async () => {
    const db = await seeded()
    await history(db, 30)
    const before = await rows(db, memoryColumns)
    const versions = await rows(db, 'SELECT id, version FROM cards ORDER BY id')
    const view = await accepted(db)
    expect(view.sets).toHaveLength(1)
    expect(view.sets[0]?.active).toBe(true)
    expect(view.offered).toBe(false)
    expect((await listBackups(db.dir)).some((b) => b.name.endsWith('-weights.db'))).toBe(true)
    const after = await rows(db, memoryColumns)
    expect(after).not.toEqual(before)
    const due = (list: Record<string, unknown>[]) => list.map((r) => [r.due_at, r.scheduled_days, r.state, r.reps, r.lapses, r.success_days, r.first_rating])
    expect(due(after)).toEqual(due(before))
    expect(await rows(db, 'SELECT id, version - 1 AS version FROM cards ORDER BY id')).toEqual(versions)

    unwrap(await memory.useWeights(db, { id: null, moveDueDates: false }, LATER))
    expect(await rows(db, memoryColumns)).toEqual(before)
    const set = view.sets[0]?.id as string
    unwrap(await memory.useWeights(db, { id: set, moveDueDates: false }, LATER))
    expect(await rows(db, memoryColumns)).toEqual(after)
    expect((await memory.useWeights(db, { id: randomUUID(), moveDueDates: false }, LATER)).ok).toBe(false)
  })

  it('REQ-013 keeps a grade that lands while the weights are being fitted', async () => {
    const db = await seeded()
    await history(db, 30)
    const report = unwrap(await memory.fitWeights(db, null, LATER))
    const accepting = memory.acceptFit(db, { fitId: report.fitId, moveDueDates: false }, LATER)
    const session = await start(db, LATER)
    const graded = session.current?.id as string
    await grade(db, session, 1, LATER + MINUTE)
    unwrap(await accepting)
    expect(await count(db, `SELECT count(*) AS n FROM review_logs WHERE card_id = '${graded}'`)).toBe(31)
    // What the card says is what its whole history gives under the new weights.
    const { scheduler } = await schedulerFor(db.orm)
    const logs = await repo.cardHistory(db.orm, graded)
    const state = scheduler.replay(graded, scheduler.newState(logs[0]!.dueAt), logs.map((l) => ({ rating: l.rating as Grade, reviewedAt: l.reviewedAt })))
    expect((await cardRow(db, graded)).stability).toBeCloseTo(state.stability, 8)
    expect((await cardRow(db, graded)).reps).toBe(31)
  })

  it('REQ-013 changes nothing if the replay dies half way', async () => {
    const db = await seeded()
    await history(db, 30)
    const report = unwrap(await memory.fitWeights(db, null, LATER))
    const ids = await rows<{ id: string }>(db, 'SELECT id FROM cards ORDER BY id')
    const before = await rows(db, 'SELECT * FROM cards ORDER BY id')
    await db.orm.run(sql.raw(`CREATE TRIGGER die BEFORE UPDATE ON cards WHEN OLD.id = '${ids[Math.floor(ids.length / 2)]!.id}' BEGIN SELECT RAISE(ABORT, 'killed'); END`))
    expect((await memory.acceptFit(db, { fitId: report.fitId, moveDueDates: true }, LATER)).ok).toBe(false)
    expect(await rows(db, 'SELECT * FROM cards ORDER BY id')).toEqual(before)
    expect(await count(db, 'SELECT count(*) AS n FROM weight_sets')).toBe(0)
  })

  it('REQ-002 REQ-013 undoes, changes the weights and undoes again', async () => {
    const db = await seeded()
    await history(db, 30)
    let view = await start(db, LATER)
    const first = view.current?.id as string
    const original = await cardRow(db, first)
    view = await grade(db, view, 3, LATER)
    const second = view.current?.id as string
    const originalSecond = await cardRow(db, second)
    view = await grade(db, view, 1, LATER + MINUTE)
    view = unwrap(await undo(db, view, LATER + 2 * MINUTE))
    expect(await cardRow(db, second)).toEqual(originalSecond)

    await accepted(db)
    view = unwrap(await study.getSession(db, { sessionId: view.sessionId }, LATER + 3 * MINUTE))
    unwrap(await undo(db, view, LATER + 3 * MINUTE))
    // Rebuilt under the new weights from the reviews that are left.
    const { scheduler } = await schedulerFor(db.orm)
    const logs = await repo.cardHistory(db.orm, first)
    const state = scheduler.replay(first, scheduler.newState(logs[0]!.dueAt), logs.map((l) => ({ rating: l.rating as Grade, reviewedAt: l.reviewedAt })))
    const now = await cardRow(db, first)
    expect(now.reps).toBe(original.reps)
    expect(now.stability).toBeCloseTo(state.stability, 8)

    // Back to the defaults, the card is as it was before the grade that was undone.
    unwrap(await memory.useWeights(db, { id: null, moveDueDates: true }, LATER + 4 * MINUTE))
    expect((await cardRow(db, first)).stability).toBeCloseTo(original.stability as number, 8)
    expect((await cardRow(db, first)).due_at).toBe(original.due_at)
  })

  it('REQ-003 moves due dates only when asked', async () => {
    const db = await seeded()
    await history(db, 6)
    const due = () => rows(db, 'SELECT id, due_at FROM cards ORDER BY id')
    const before = await due()
    unwrap(await study.saveSettings(db, { ...DEFAULT_SETTINGS, desiredRetention: 0.8 }, LATER))
    expect(await due()).toEqual(before)
    const { moved } = unwrap(await memory.moveDueDates(db, null, LATER))
    expect(moved).toBeGreaterThan(0)
    expect(await due()).not.toEqual(before)
    expect(unwrap(await memory.moveDueDates(db, null, LATER)).moved).toBe(0)
  })

  it('REQ-013 replays any history back to the state it was saved with', async () => {
    const scheduler = await createScheduler({ ...DEFAULT_SETTINGS, weights: DEFAULT_WEIGHTS })
    await fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 1, max: 4 }), fc.integer({ min: 0, max: 40 * 1440 })), { maxLength: 12 }), (steps) => {
        let now = at(1)
        let state = scheduler.newState(now)
        const done: { rating: Grade; reviewedAt: number }[] = []
        for (const [rating, minutes] of steps) {
          now += minutes * MINUTE
          state = scheduler.review({ ...state, cardId: 'p' }, rating as Grade, now).state
          done.push({ rating: rating as Grade, reviewedAt: now })
        }
        expect(scheduler.replay('p', scheduler.newState(at(1)), done)).toEqual(state)
      }),
    )
  })

  it('REQ-013 fits in a worker thread while the main thread goes on', async () => {
    const cards = Array.from({ length: 2000 }, (_, c) => ({
      ratings: Array.from({ length: 10 }, (_, i) => ((c + i) % 7 === 0 ? 1 : 3)),
      deltas: Array.from({ length: 10 }, (_, i) => (i === 0 ? 0 : i * 2 + (c % 3) * 0.01)),
    }))
    const train = cards.flatMap((_, c) => [2, 3, 4, 5, 6, 7, 8, 9].flatMap((n) => [c, n]))
    const test = cards.flatMap((_, c) => [c, 10])
    let ticks = 0
    let longest = 0
    let last = performance.now()
    const timer = setInterval(() => {
      longest = Math.max(longest, performance.now() - last)
      last = performance.now()
      ticks++
    }, 10)
    const begin = performance.now()
    const result = await runFit({ cards, train, test, current: DEFAULT_WEIGHTS })
    clearInterval(timer)
    console.log(`fit of 20,000 reviews: ${(performance.now() - begin).toFixed(0)} ms, longest pause of the main thread ${longest.toFixed(0)} ms`)
    expect(result.weights).toHaveLength(DEFAULT_WEIGHTS.length)
    expect(result.fitted?.logLoss).toBeGreaterThan(0)
    expect(ticks).toBeGreaterThan(0)
  }, 60_000)

  it('REQ-6106 B9 persists an unaccepted personal weights fit across database restarts', async () => {
    const db = await seeded()
    await history(db, 30)
    const report = unwrap(await memory.fitWeights(db, null, LATER))
    expect(await count(db, "SELECT count(*) AS n FROM settings WHERE key = 'pending_weight_fit'")).toBe(1)
    const dir = db.dir
    await db.close(LATER + MINUTE)
    const reopened = await openTest(dir, LATER + 2 * MINUTE)
    const view = unwrap(await memory.acceptFit(reopened, { fitId: report.fitId, moveDueDates: false }, LATER + 2 * MINUTE))
    expect(view.sets).toHaveLength(1)
    expect(view.sets[0]?.active).toBe(true)
    expect(await count(reopened, "SELECT count(*) AS n FROM settings WHERE key = 'pending_weight_fit'")).toBe(0)
  })
})
