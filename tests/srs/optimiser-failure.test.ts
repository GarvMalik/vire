import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { sql } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as memory from '~/db/memory-service.server'
import { runFit, type FitJob } from '~/db/optimise-worker.server'
import type * as Worker from '~/db/optimise-worker.server'
import { studyDayOf } from '~/lib/shared/day'
import { isBetter, trainingSet } from '~/lib/srs/optimise'
import { DEFAULT_WEIGHTS, WEIGHT_COUNT } from '~/lib/srs/scheduler'
import { at, cleanUp, rows, seeded, unwrap } from './helpers'

// Whole histories are written and fitted here, which is slow beside other test files on a busy machine.
vi.setConfig({ testTimeout: 60_000 })

/** The real worker, made to fail or to run out of time. */
const fault = vi.hoisted(() => ({ kind: null as 'fails' | 'times out' | null }))
vi.mock('~/db/optimise-worker.server', async (original) => {
  const real = await original<typeof Worker>()
  return {
    runFit: (job: FitJob, timeoutMs?: number) =>
      fault.kind === 'fails'
        ? real.runFit({ ...job, cards: [], train: [0, 2] })
        : real.runFit(job, fault.kind === 'times out' ? 1 : timeoutMs),
  }
})

afterEach(async () => {
  fault.kind = null
  await cleanUp()
})

/** 40 cards with 10 reviews each, put straight into the log. */
async function studied() {
  const db = await seeded()
  const [card] = await rows<{ id: string }>(db, 'SELECT id FROM cards LIMIT 1')
  for (let i = 0; i < 320; i++) {
    const [day, first] = [1 + (i % 20), i % 20 === 0]
    const when = at(1) + day * 86_400_000
    await db.orm.run(sql`
      INSERT INTO review_logs (id, card_id, attempt_id, rating, state, schedule_status, stability, stability_fast, difficulty, due_at,
        reps, lapses, scheduled_days, learning_step, misses, reviewed_at, study_day, duration_ms, settings)
      VALUES (${randomUUID()}, ${card!.id}, ${randomUUID()}, ${i % 5 === 0 ? 1 : 3}, ${first ? 0 : 2}, 'review', 1, 1, 5, ${when},
        0, 0, 0, 0, 0, ${when + i}, ${`2026-12-${String(day).padStart(2, '0')}`}, 1000, '{"desiredRetention":0.9,"maximumIntervalDays":365}')
    `)
  }
  const id = randomUUID()
  await db.orm.run(sql`INSERT INTO weight_sets VALUES (${id}, 'FSRS-7', ${JSON.stringify(DEFAULT_WEIGHTS)}, NULL, NULL, 1, 5)`)
  return { db, active: () => rows(db, 'SELECT id FROM weight_sets WHERE active = 1'), id }
}

const job: FitJob = { cards: [{ ratings: [3, 3], deltas: [0, 3] }], train: [0, 2], test: [0, 2], current: null }

describe('the optimiser fails', () => {
  it('REQ-013 rejects, and does not hang, when the worker fails or takes too long', async () => {
    fault.kind = null
    await expect(runFit({ ...job, cards: [] })).rejects.toThrow('optimiser failed')
    fault.kind = 'times out'
    await expect(runFit(job)).rejects.toThrow('took too long')
  })

  for (const kind of ['fails', 'times out'] as const) {
    it(`REQ-013 says it is unavailable and keeps the old weights when the worker ${kind}`, async () => {
      const { db, active, id } = await studied()
      const report = unwrap(await memory.fitWeights(db, null, at(30)))
      fault.kind = kind
      for (const result of [
        await memory.fitWeights(db, null, at(30)),
        await memory.acceptFit(db, { fitId: report.fitId, moveDueDates: false }, at(30)),
      ])
        expect(result.ok ? null : result.error.code).toBe('unavailable')
      expect(await active()).toEqual([{ id }])
      expect(await rows(db, 'SELECT count(*) AS n FROM weight_sets')).toEqual([{ n: 1 }])
    })
  }
})

describe('REQ-6203 safe FSRS-7 optimisation', () => {
  it('passes modelVersion FSRS-7 explicitly and never calls computeOptimalSteps', () => {
    const src = readFileSync(resolve('src/db/optimise-worker.server.ts'), 'utf8')
    expect(src).toContain("modelVersion: 'FSRS-7'")
    expect(src).not.toContain('computeOptimalSteps')
  })

  it('respects IANA timezone day boundaries (Europe/Helsinki) and epoch filtering in trainingSet', () => {
    // 2026-12-01 01:30 UTC = 03:30 Helsinki (2026-11-30 study day, before 04:00)
    // 2026-12-01 02:30 UTC = 04:30 Helsinki (2026-12-01 study day, after 04:00)
    const beforeBoundary = Date.UTC(2026, 11, 1, 1, 30)
    const afterBoundary = Date.UTC(2026, 11, 1, 2, 30)
    expect(studyDayOf(beforeBoundary, 'Europe/Helsinki')).toBe('2026-11-30')
    expect(studyDayOf(afterBoundary, 'Europe/Helsinki')).toBe('2026-12-01')
    expect(studyDayOf(afterBoundary, 'UTC')).toBe('2026-11-30')

    const set = trainingSet(
      [
        { cardId: 'c1', rating: 3, reviewedAt: beforeBoundary, studyDay: '2026-12-01', state: 0, epochId: 2 },
        { cardId: 'c1', rating: 3, reviewedAt: afterBoundary, studyDay: '2026-12-01', state: 2, epochId: 2 },
        { cardId: 'c2', rating: 3, reviewedAt: beforeBoundary, studyDay: '2026-11-30', state: 0, epochId: 1 },
        { cardId: 'c2', rating: 3, reviewedAt: afterBoundary, studyDay: '2026-12-01', state: 2, epochId: 1 },
      ],
      0,
      { timeZone: 'Europe/Helsinki', epochId: 2 },
    )
    expect(set.usable).toBe(2)
    expect(set.cards).toHaveLength(1)
  })

  it('rejects overfitted or degraded weights on noisy synthetic review logs', async () => {
    expect(isBetter({ logLoss: 0.45, rmse: 0.08 }, { logLoss: 0.5, rmse: 0.09 })).toBe(true)
    expect(isBetter({ logLoss: 0.45, rmse: 0.1 }, { logLoss: 0.5, rmse: 0.09 })).toBe(false)
    expect(isBetter({ logLoss: Number.NaN, rmse: 0.05 }, { logLoss: 0.5, rmse: 0.09 })).toBe(false)

    // Regime-shift synthetic log: training window is almost all Good, held-out tail flips to heavy Again lapses,
    // so fitting exclusively to the early regime degrades held-out log-loss/RMSE vs FSRS-7 defaults.
    const cards: FitJob['cards'] = []
    const train: number[] = []
    const test: number[] = []
    for (let c = 0; c < 40; c++) {
      const ratings = [3, 3, 3, 3, 3, 3, 1, 1]
      const deltas = [0, 1, 2, 4, 8, 16, 1, 1]
      cards.push({ ratings, deltas })
      for (let len = 2; len <= 6; len++) train.push(c, len)
      for (let len = 7; len <= 8; len++) test.push(c, len)
    }
    const result = await runFit({ cards, train, test, current: DEFAULT_WEIGHTS, evaluateSplits: true })
    expect(result.weights).toHaveLength(WEIGHT_COUNT)
    expect(result.current).not.toBeNull()
    expect(result.fitted).not.toBeNull()
    expect(result.splits).not.toBeNull()
    expect(result.splits?.logLoss).toBeGreaterThan(0)
    expect(isBetter(result.fitted!, result.current!)).toBe(false)
  })
})
